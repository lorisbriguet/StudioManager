import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";

/**
 * Ask where to save a file, then write it there. False when the user cancels.
 *
 * Never an `<a download>`: the web view then writes to Downloads itself, macOS
 * asks for access to that folder, and the app cannot quit until it is answered.
 * A place picked in the save dialog needs no permission.
 */
export async function saveFileAs(name: string, content: Uint8Array | string): Promise<boolean> {
  const extension = name.slice(name.lastIndexOf(".") + 1);
  const path = await save({
    defaultPath: name,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (!path) return false;
  await writeFile(path, typeof content === "string" ? new TextEncoder().encode(content) : content);
  return true;
}
