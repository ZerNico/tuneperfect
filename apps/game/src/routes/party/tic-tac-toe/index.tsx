import { createFileRoute } from "@tanstack/solid-router";

import { partySongs, takeDuelResult } from "~/lib/party/common";
import TicTacToeScreen from "~/screens/party/tic-tac-toe/index";
import { ticTacToeStore } from "~/stores/party/tic-tac-toe";

export const Route = createFileRoute("/party/tic-tac-toe/")({
  component: TicTacToeScreen,
  loader: async () => {
    const result = takeDuelResult("/party/tic-tac-toe");
    if (result) ticTacToeStore.resolveDuel(result, partySongs());
  },
});
