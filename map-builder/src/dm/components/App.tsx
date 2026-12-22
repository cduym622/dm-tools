import { useStore } from "../store";
import { StartScreen } from "./StartScreen";
import { MapList } from "./MapList";
import { Editor } from "./Editor";
import { Toast } from "./Toast";

export function App() {
  const loaded = useStore((s) => s.loaded);
  const screen = useStore((s) => s.screen);
  const hasProfile = useStore((s) => s.activeProfileId !== null);
  const hasDoc = useStore((s) => s.doc !== null);

  if (!loaded) return null;
  let view;
  if (screen === "start" || !hasProfile) view = <StartScreen />;
  else if (screen === "editor" && hasDoc) view = <Editor />;
  else view = <MapList />;
  return (
    <>
      {view}
      <Toast />
    </>
  );
}
