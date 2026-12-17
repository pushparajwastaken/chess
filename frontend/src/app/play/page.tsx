import type { Metadata } from "next";
import { PlayScreen } from "@/components/game/PlayScreen";

export const metadata: Metadata = {
  title: "Play",
  description: "Get paired with the next player and play a casual game of chess.",
};

export default function PlayPage() {
  return <PlayScreen />;
}
