import { navigate } from "../router";
import { signOutApi } from "./client";
import { setSession } from "./session";

/** Sign Out, or a session the API no longer knows: forget it here and show the sign-in page (Simulator or Live). */
export async function signOut(tellApi = true) {
  if (tellApi) await signOutApi();
  setSession(null);
  navigate("/");
}
