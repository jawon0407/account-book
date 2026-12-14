import { Redirect } from "expo-router";
/** Callback parameters are handled only by EntryFlow after secure-store restoration, never rendered. */
export default function AuthReturn() { return <Redirect href="/" />; }
