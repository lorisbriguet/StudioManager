import { invoke } from "@tauri-apps/api/core";
import { switchDb, seedPresentationDb } from "../db";
import { useAppStore } from "../stores/app-store";
import { flushAll } from "./quitFlush";

export async function enterTestMode(): Promise<void> {
  await invoke<string>("enter_test_mode");
  await switchDb("studiomanager_test.db");
  useAppStore.getState().setTestMode(true);
}

// Leaving a mode deletes its database. Text that waits for the autosave is
// written there first: it belongs to the mode, not to the real article.

export async function exitTestMode(): Promise<void> {
  await flushAll();
  await invoke("exit_test_mode");
  await switchDb("studiomanager.db");
  useAppStore.getState().setTestMode(false);
}

export async function enterPresentationMode(): Promise<void> {
  await invoke<string>("enter_presentation_mode");
  await switchDb("studiomanager_presentation.db");
  await seedPresentationDb();
  useAppStore.getState().setPresentationMode(true);
}

export async function exitPresentationMode(): Promise<void> {
  await flushAll();
  await invoke("exit_presentation_mode");
  await switchDb("studiomanager.db");
  useAppStore.getState().setPresentationMode(false);
}
