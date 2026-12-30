import { Effect, FileSystem, Option } from "effect"
import { CliError } from "effect/cli"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { ServerProcess } from "../../server-process"

export default Runtime.handler(Commands, (input) =>
  Effect.gen(function* () {
    const requestedDirectory = Option.getOrUndefined(input.directory)
    if (requestedDirectory !== undefined) {
      const isDirectory = yield* FileSystem.FileSystem.pipe(
        Effect.flatMap((fileSystem) => fileSystem.stat(requestedDirectory)),
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      )
      // `opencode login` reads as a mistyped command more often than a directory, so answer with help, not ENOENT.
      if (!isDirectory)
        return yield* new CliError.ShowHelp({
          commandPath: [Commands.name],
          errors: [new CliError.ValidationError({ message: `No directory or command named "${requestedDirectory}"` })],
        })
      process.chdir(requestedDirectory)
    }
    return yield* ServerProcess.run({
      mode: "default",
      localNoAuth: input.localNoAuth,
      hostname: Option.getOrUndefined(input.hostname),
      port: Option.getOrUndefined(input.port),
      cors: input.cors.length > 0 ? input.cors : undefined,
    })
  }),
)
