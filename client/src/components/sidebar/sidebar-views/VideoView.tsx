import { useAppContext } from "@/context/AppContext"
import { useSocket } from "@/context/SocketContext"
import { useViews } from "@/context/ViewContext"
import useResponsive from "@/hooks/useResponsive"
import { SocketEvent } from "@/types/socket"
import { VIEWS } from "@/types/view"
import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react"
import toast from "react-hot-toast"
import {
    FiMic,
    FiMicOff,
    FiMonitor,
    FiPhoneOff,
    FiVideo,
    FiVideoOff,
    FiX,
} from "react-icons/fi"

interface VideoParticipant {
    socketId: string
    username: string
}

interface VideoTileProps {
    name: string
    stream: MediaStream | null
    isLocal?: boolean
    cameraOff?: boolean
}

const ICE_SERVERS: RTCConfiguration = {
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
}

function VideoTile({
    name,
    stream,
    isLocal = false,
    cameraOff = false,
}: VideoTileProps) {
    const videoRef = useRef<HTMLVideoElement>(null)

    useEffect(() => {
        if (videoRef.current) {
            videoRef.current.srcObject = stream
        }
    }, [stream])

    return (
        <div className="relative aspect-video min-h-[120px] overflow-hidden rounded-lg bg-[#111318]">
            {stream && (
                <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted={isLocal}
                    className={`h-full w-full object-cover ${
                        cameraOff ? "hidden" : ""
                    }`}
                />
            )}
            {(!stream || cameraOff) && (
                <div className="flex h-full items-center justify-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#3D404A] text-xl font-semibold text-white">
                        {name.charAt(0).toUpperCase()}
                    </div>
                </div>
            )}
            <div className="absolute bottom-0 left-0 right-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent p-2 pt-6 text-xs text-white">
                <span className="truncate">{name}</span>
                {cameraOff && <span>Camera off</span>}
            </div>
        </div>
    )
}

function VideoView() {
    const { viewHeight } = useResponsive()
    const { socket } = useSocket()
    const { currentUser } = useAppContext()
    const { setActiveView } = useViews()
    const [permissionStatus, setPermissionStatus] = useState<
        "idle" | "requesting" | "granted" | "denied"
    >("idle")
    const [permissionError, setPermissionError] = useState("")
    const [isJoined, setIsJoined] = useState(false)
    const [localStream, setLocalStream] = useState<MediaStream | null>(null)
    const [remoteStreams, setRemoteStreams] = useState<
        Record<string, MediaStream>
    >({})
    const [remoteParticipants, setRemoteParticipants] = useState<
        VideoParticipant[]
    >([])
    const [isMuted, setIsMuted] = useState(false)
    const [cameraOff, setCameraOff] = useState(false)
    const [sharingScreen, setSharingScreen] = useState(false)
    const cameraStreamRef = useRef<MediaStream | null>(null)
    const displayStreamRef = useRef<MediaStream | null>(null)
    const peersRef = useRef(new Map<string, RTCPeerConnection>())
    const pendingCandidatesRef = useRef(
        new Map<string, RTCIceCandidateInit[]>(),
    )

    const closePeer = useCallback((socketId: string) => {
        peersRef.current.get(socketId)?.close()
        peersRef.current.delete(socketId)
        pendingCandidatesRef.current.delete(socketId)
        setRemoteStreams((streams) => {
            const nextStreams = { ...streams }
            delete nextStreams[socketId]
            return nextStreams
        })
    }, [])

    const createPeerConnection = useCallback(
        (remoteSocketId: string) => {
            const existingPeer = peersRef.current.get(remoteSocketId)
            if (existingPeer) return existingPeer

            const peer = new RTCPeerConnection(ICE_SERVERS)
            const stream =
                displayStreamRef.current ?? cameraStreamRef.current
            stream?.getTracks().forEach((track) => {
                peer.addTrack(track, stream)
            })

            peer.onicecandidate = ({ candidate }) => {
                if (!candidate) return
                socket.emit(SocketEvent.VIDEO_CALL_ICE_CANDIDATE, {
                    targetSocketId: remoteSocketId,
                    candidate: candidate.toJSON(),
                })
            }

            peer.ontrack = ({ streams, track }) => {
                const stream = streams[0] ?? new MediaStream([track])
                setRemoteStreams((currentStreams) => ({
                    ...currentStreams,
                    [remoteSocketId]: stream,
                }))
            }

            peer.onconnectionstatechange = () => {
                if (peer.connectionState === "failed") {
                    closePeer(remoteSocketId)
                }
            }

            peersRef.current.set(remoteSocketId, peer)
            return peer
        },
        [closePeer, socket],
    )

    const createOffer = useCallback(
        async (remoteSocketId: string) => {
            try {
                const peer = createPeerConnection(remoteSocketId)
                const offer = await peer.createOffer()
                await peer.setLocalDescription(offer)
                socket.emit(SocketEvent.VIDEO_CALL_OFFER, {
                    targetSocketId: remoteSocketId,
                    offer,
                })
            } catch (error) {
                console.error("Unable to create video offer", error)
                toast.error("Unable to connect to this video participant")
            }
        },
        [createPeerConnection, socket],
    )

    const handleParticipants = useCallback(
        ({ participants }: { participants: VideoParticipant[] }) => {
            setRemoteParticipants(participants)
        },
        [],
    )

    const handlePeerJoined = useCallback(
        ({ socketId, username }: VideoParticipant) => {
            setRemoteParticipants((participants) => {
                if (
                    participants.some(
                        (participant) => participant.socketId === socketId,
                    )
                ) {
                    return participants
                }
                return [...participants, { socketId, username }]
            })
            void createOffer(socketId)
        },
        [createOffer],
    )

    const handlePeerLeft = useCallback(
        ({ socketId }: { socketId: string }) => {
            closePeer(socketId)
            setRemoteParticipants((participants) =>
                participants.filter(
                    (participant) => participant.socketId !== socketId,
                ),
            )
        },
        [closePeer],
    )

    const handleOffer = useCallback(
        async ({
            fromSocketId,
            offer,
        }: {
            fromSocketId: string
            offer: RTCSessionDescriptionInit
        }) => {
            try {
                const peer = createPeerConnection(fromSocketId)
                await peer.setRemoteDescription(
                    new RTCSessionDescription(offer),
                )
                const answer = await peer.createAnswer()
                await peer.setLocalDescription(answer)
                socket.emit(SocketEvent.VIDEO_CALL_ANSWER, {
                    targetSocketId: fromSocketId,
                    answer,
                })

                const pendingCandidates =
                    pendingCandidatesRef.current.get(fromSocketId) ?? []
                await Promise.all(
                    pendingCandidates.map((candidate) =>
                        peer.addIceCandidate(candidate),
                    ),
                )
                pendingCandidatesRef.current.delete(fromSocketId)
            } catch (error) {
                console.error("Unable to answer video offer", error)
                toast.error("Unable to connect to this video participant")
            }
        },
        [createPeerConnection, socket],
    )

    const handleAnswer = useCallback(
        async ({
            fromSocketId,
            answer,
        }: {
            fromSocketId: string
            answer: RTCSessionDescriptionInit
        }) => {
            try {
                const peer = peersRef.current.get(fromSocketId)
                if (!peer) return
                await peer.setRemoteDescription(
                    new RTCSessionDescription(answer),
                )
                const pendingCandidates =
                    pendingCandidatesRef.current.get(fromSocketId) ?? []
                await Promise.all(
                    pendingCandidates.map((candidate) =>
                        peer.addIceCandidate(candidate),
                    ),
                )
                pendingCandidatesRef.current.delete(fromSocketId)
            } catch (error) {
                console.error("Unable to apply video answer", error)
                toast.error("Unable to connect to this video participant")
            }
        },
        [],
    )

    const handleIceCandidate = useCallback(
        async ({
            fromSocketId,
            candidate,
        }: {
            fromSocketId: string
            candidate: RTCIceCandidateInit
        }) => {
            try {
                const peer = peersRef.current.get(fromSocketId)
                if (!peer?.remoteDescription) {
                    const pendingCandidates =
                        pendingCandidatesRef.current.get(fromSocketId) ?? []
                    pendingCandidates.push(candidate)
                    pendingCandidatesRef.current.set(
                        fromSocketId,
                        pendingCandidates,
                    )
                    return
                }
                await peer.addIceCandidate(candidate)
            } catch (error) {
                console.error("Unable to add video ICE candidate", error)
            }
        },
        [],
    )

    useEffect(() => {
        socket.on(SocketEvent.VIDEO_CALL_PARTICIPANTS, handleParticipants)
        socket.on(SocketEvent.VIDEO_CALL_USER_JOINED, handlePeerJoined)
        socket.on(SocketEvent.VIDEO_CALL_USER_LEFT, handlePeerLeft)
        socket.on(SocketEvent.VIDEO_CALL_OFFER, handleOffer)
        socket.on(SocketEvent.VIDEO_CALL_ANSWER, handleAnswer)
        socket.on(
            SocketEvent.VIDEO_CALL_ICE_CANDIDATE,
            handleIceCandidate,
        )

        return () => {
            socket.off(
                SocketEvent.VIDEO_CALL_PARTICIPANTS,
                handleParticipants,
            )
            socket.off(
                SocketEvent.VIDEO_CALL_USER_JOINED,
                handlePeerJoined,
            )
            socket.off(SocketEvent.VIDEO_CALL_USER_LEFT, handlePeerLeft)
            socket.off(SocketEvent.VIDEO_CALL_OFFER, handleOffer)
            socket.off(SocketEvent.VIDEO_CALL_ANSWER, handleAnswer)
            socket.off(
                SocketEvent.VIDEO_CALL_ICE_CANDIDATE,
                handleIceCandidate,
            )
        }
    }, [
        handleAnswer,
        handleIceCandidate,
        handleOffer,
        handleParticipants,
        handlePeerJoined,
        handlePeerLeft,
        socket,
    ])

    useEffect(() => {
        return () => {
            socket.emit(SocketEvent.VIDEO_CALL_LEAVE)
            cameraStreamRef.current?.getTracks().forEach((track) => {
                track.stop()
            })
            displayStreamRef.current?.getTracks().forEach((track) => {
                track.stop()
            })
            peersRef.current.forEach((peer) => peer.close())
            peersRef.current.clear()
        }
    }, [socket])

    const requestPermission = async () => {
        setPermissionStatus("requesting")
        setPermissionError("")

        try {
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error("Media devices are not supported")
            }

            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                },
                video: {
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                    facingMode: "user",
                },
            })

            cameraStreamRef.current = stream
            setLocalStream(stream)
            setPermissionStatus("granted")
            setIsJoined(true)
            socket.emit(SocketEvent.VIDEO_CALL_JOIN)
        } catch (error) {
            console.error("Unable to access camera or microphone", error)
            setPermissionStatus("denied")
            setPermissionError(
                "Camera or microphone access was denied. Check your browser permissions and try again.",
            )
        }
    }

    const stopCall = useCallback(() => {
        socket.emit(SocketEvent.VIDEO_CALL_LEAVE)
        cameraStreamRef.current?.getTracks().forEach((track) => track.stop())
        displayStreamRef.current?.getTracks().forEach((track) => track.stop())
        cameraStreamRef.current = null
        displayStreamRef.current = null
        peersRef.current.forEach((peer) => peer.close())
        peersRef.current.clear()
        pendingCandidatesRef.current.clear()
        setLocalStream(null)
        setRemoteStreams({})
        setRemoteParticipants([])
        setIsJoined(false)
        setPermissionStatus("idle")
        setPermissionError("")
        setIsMuted(false)
        setCameraOff(false)
        setSharingScreen(false)
    }, [socket])

    const exitVideoView = () => {
        stopCall()
        setActiveView(VIEWS.FILES)
    }

    const toggleMute = () => {
        const audioTrack = cameraStreamRef.current?.getAudioTracks()[0]
        if (!audioTrack) return
        audioTrack.enabled = isMuted
        setIsMuted(!isMuted)
    }

    const toggleCamera = () => {
        const videoTrack = cameraStreamRef.current?.getVideoTracks()[0]
        if (!videoTrack) return
        videoTrack.enabled = cameraOff
        setCameraOff(!cameraOff)
    }

    const stopScreenShare = useCallback(async () => {
        const displayStream = displayStreamRef.current
        const displayTrack = displayStream?.getVideoTracks()[0]
        if (displayTrack) displayTrack.onended = null
        displayStream?.getTracks().forEach((track) => track.stop())
        displayStreamRef.current = null

        const cameraStream = cameraStreamRef.current
        const cameraTrack = cameraStream?.getVideoTracks()[0]
        setLocalStream(cameraStream)
        setSharingScreen(false)

        if (cameraTrack) {
            await Promise.all(
                Array.from(peersRef.current.values()).map((peer) =>
                    peer
                        .getSenders()
                        .find((sender) => sender.track?.kind === "video")
                        ?.replaceTrack(cameraTrack),
                ),
            )
        }
    }, [])

    const startScreenShare = async () => {
        try {
            if (!navigator.mediaDevices?.getDisplayMedia) {
                throw new Error("Screen sharing is not supported")
            }

            const displayStream =
                await navigator.mediaDevices.getDisplayMedia({
                    video: true,
                    audio: true,
                })
            displayStreamRef.current = displayStream
            setLocalStream(displayStream)
            setSharingScreen(true)

            const displayTrack = displayStream.getVideoTracks()[0]
            if (displayTrack) {
                displayTrack.onended = () => {
                    void stopScreenShare()
                }
                await Promise.all(
                    Array.from(peersRef.current.values()).map((peer) =>
                        peer
                            .getSenders()
                            .find(
                                (sender) =>
                                    sender.track?.kind === "video",
                            )
                            ?.replaceTrack(displayTrack),
                    ),
                )
            }
        } catch (error) {
            console.error("Unable to share screen", error)
            toast.error("Unable to share your screen")
        }
    }

    const toggleScreenShare = () => {
        if (sharingScreen) {
            void stopScreenShare()
        } else {
            void startScreenShare()
        }
    }

    const localName = currentUser.username
        ? `${currentUser.username} (You)`
        : "You"

    return (
        <div
            className="flex max-h-full min-h-[400px] w-full flex-col gap-3 overflow-y-auto p-4"
            style={{ height: viewHeight }}
        >
            <div className="view-title flex items-center justify-between">
                <h1>Video Call</h1>
                <button
                    type="button"
                    onClick={exitVideoView}
                    title="Exit video view"
                    className="rounded p-1 text-white/70 transition-colors hover:bg-darkHover hover:text-white"
                >
                    <FiX size={20} />
                </button>
            </div>

            {!isJoined ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-darkHover bg-[#111318] p-6 text-center">
                    <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/20 text-primary">
                        <FiVideo size={30} />
                    </div>
                    <h2 className="text-lg font-semibold">Join video call</h2>
                    <p className="mt-2 text-sm text-white/60">
                        Allow camera and microphone access to join the room
                        queue.
                    </p>
                    {permissionStatus === "denied" && (
                        <p className="mt-3 text-sm text-red-400">
                            {permissionError}
                        </p>
                    )}
                    <button
                        type="button"
                        onClick={requestPermission}
                        disabled={permissionStatus === "requesting"}
                        className="mt-5 rounded-md bg-primary px-4 py-2 font-semibold text-black disabled:cursor-not-allowed disabled:opacity-60"
                    >
                        {permissionStatus === "requesting"
                            ? "Requesting permission..."
                            : permissionStatus === "denied"
                              ? "Try again"
                              : "Allow camera & microphone"}
                    </button>
                </div>
            ) : (
                <>
                    <div className="flex items-center justify-between text-xs text-white/60">
                        <span>
                            {remoteParticipants.length + 1} participant
                            {remoteParticipants.length === 0 ? "" : "s"}
                        </span>
                        <span className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full bg-green-400" />
                            Connected
                        </span>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <VideoTile
                            name={localName}
                            stream={localStream}
                            isLocal
                            cameraOff={cameraOff}
                        />
                        {remoteParticipants.map((participant) => (
                            <VideoTile
                                key={participant.socketId}
                                name={participant.username}
                                stream={
                                    remoteStreams[participant.socketId] ?? null
                                }
                            />
                        ))}
                    </div>

                    {remoteParticipants.length === 0 && (
                        <div className="rounded-lg border border-darkHover p-3 text-center text-sm text-white/50">
                            Waiting for others to join...
                        </div>
                    )}

                    <div className="mt-auto flex justify-center gap-3 border-t border-darkHover pt-3">
                        <button
                            type="button"
                            onClick={toggleMute}
                            title={isMuted ? "Unmute" : "Mute"}
                            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#3D404A] text-white hover:bg-[#4A4E5A]"
                        >
                            {isMuted ? (
                                <FiMicOff size={20} />
                            ) : (
                                <FiMic size={20} />
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={toggleCamera}
                            title={
                                cameraOff
                                    ? "Turn camera on"
                                    : "Turn camera off"
                            }
                            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#3D404A] text-white hover:bg-[#4A4E5A]"
                        >
                            {cameraOff ? (
                                <FiVideoOff size={20} />
                            ) : (
                                <FiVideo size={20} />
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={toggleScreenShare}
                            title={
                                sharingScreen
                                    ? "Stop screen sharing"
                                    : "Share screen"
                            }
                            className={`flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-[#4A4E5A] ${
                                sharingScreen
                                    ? "bg-primary text-black"
                                    : "bg-[#3D404A]"
                            }`}
                        >
                            <FiMonitor size={20} />
                        </button>
                        <button
                            type="button"
                            onClick={stopCall}
                            title="End call"
                            className="flex h-11 w-11 items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-600"
                        >
                            <FiPhoneOff size={20} />
                        </button>
                    </div>
                </>
            )}
        </div>
    )
}

export default VideoView
