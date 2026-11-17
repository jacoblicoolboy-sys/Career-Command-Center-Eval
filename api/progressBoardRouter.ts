import { z } from "zod";
import { projectListSchema } from "@contracts/progressBoard";
import { createRouter, publicQuery } from "./middleware";
import {
  findProgressBoard,
  saveProgressBoard,
} from "./queries/progressBoard";

export const progressBoardRouter = createRouter({
  get: publicQuery.query(() => findProgressBoard()),
  save: publicQuery
    .input(z.object({ projects: projectListSchema }))
    .mutation(async ({ input }) => {
      await saveProgressBoard(input.projects);
      return { ok: true as const };
    }),
});
