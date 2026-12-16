import useResponsive from "@/hooks/useResponsive"

function VideoView() {
    const { viewHeight } = useResponsive()

    return (
        <div
            className="flex max-h-full min-h-[400px] w-full flex-col gap-2 p-4"
            style={{ height: viewHeight }}
        >
            <h1 className="view-title">Video Call</h1>
            <p>helllo</p>
        </div>
    )
}

export default VideoView
