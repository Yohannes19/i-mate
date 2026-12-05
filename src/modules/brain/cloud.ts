import { api, ApiError, API_URL, getToken } from "@/core/api";
import { db, type PersonalOSDB } from "@/core/db";

/** Whether the person has chosen to let questions go to Claude. Off unless switched on. */
export async function isCloudOn(d: PersonalOSDB = db): Promise<boolean> {
  return (await d.settings.get("cloudAi"))?.value === 1;
}

export async function setCloud(on: boolean, d: PersonalOSDB = db): Promise<void> {
  await d.settings.put({ key: "cloudAi", value: on ? 1 : 0 });
}

export type CloudAnswer = { ok: true; text: string } | { ok: false; message: string };

/** Send one question and the approved summary to the server, which asks Claude. */
export async function askCloud(question: string, context: string): Promise<CloudAnswer> {
  if (!API_URL) return { ok: false, message: "The server address isn't set up." };
  const token = await getToken();
  if (!token) return { ok: false, message: "This device isn't paired with your server yet. Pair it from Reminders, Turn on notifications." };
  try {
    return { ok: true, text: (await api.askAi(token, question, context)).answer };
  } catch (error) {
    return { ok: false, message: error instanceof ApiError ? error.message : "Something went wrong." };
  }
}
