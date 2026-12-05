import { api, ApiError, API_URL, getToken } from "@/core/api";
import { db, type PersonalOSDB } from "@/core/db";
import { declarations } from "../tools";
import type { CallModel, Content, ModelReply } from "./agent";

/** Whether the person has chosen to let questions go to Gemini. Off unless switched on. */
export async function isCloudOn(d: PersonalOSDB = db): Promise<boolean> {
  return (await d.settings.get("cloudAi"))?.value === 1;
}

export async function setCloud(on: boolean, d: PersonalOSDB = db): Promise<void> {
  await d.settings.put({ key: "cloudAi", value: on ? 1 : 0 });
}

/** A reason the cloud AI couldn't be used, worded for the person. */
export class CloudError extends Error {}

/** The model, reached through the server (which holds the API key and the daily limit). */
export const callCloudModel: CallModel = async (contents: Content[], allowTools: boolean): Promise<ModelReply> => {
  if (!API_URL) throw new CloudError("The server address isn't set up.");
  const token = await getToken();
  if (!token) throw new CloudError("You're not signed in. Sign in from Settings to use the cloud AI.");
  try {
    const reply = await api.aiChat(token, { contents, tools: declarations(), allowTools });
    return reply as ModelReply;
  } catch (error) {
    throw new CloudError(error instanceof ApiError ? error.message : "Something went wrong.");
  }
};
