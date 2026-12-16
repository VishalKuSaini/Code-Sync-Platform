import { basicDark } from "@uiw/codemirror-themes-all"
import { basicLight } from "@uiw/codemirror-themes-all"
import { red } from "@uiw/codemirror-themes-all"
import { whiteDark } from "@uiw/codemirror-themes-all"
import { whiteLight } from "@uiw/codemirror-themes-all"
import { Extension } from "@uiw/react-codemirror"

interface EditorTheme {
    [key: string]: Extension
}

export const editorThemes: EditorTheme = {

    "Basic Dark": basicDark,
    "Basic Light": basicLight,
    "Red": red,
    "White Dark": whiteDark,
    "White Light": whiteLight
}
