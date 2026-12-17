import { redirect } from "next/navigation";

/** Legacy route: the game screen now lives at /play. Kept so old links keep working. */
export default function LegacyGameRoute() {
  redirect("/play");
}
