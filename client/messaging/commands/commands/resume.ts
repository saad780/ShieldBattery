import { startCountdown } from '../../../lobbies/action-creators'
import { defineCommand } from '../command-schema'

export const resumeCommand = defineCommand({
  name: 'resume',
  description: t =>
    t('rallyroom.resume.description', 'Resume a recorded game with the original players.'),
  group: 'matchmaking',
  surfaces: ['lobby'],
  args: [
    { kind: 'word', name: 'gameId' },
    { kind: 'word', name: 'frame' },
  ],
  run({ args, dispatch, emit, t }) {
    const resumeFrame = Number(args.frame)
    if (
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(args.gameId) ||
      !/^\d+$/.test(args.frame) ||
      !Number.isSafeInteger(resumeFrame) ||
      resumeFrame < 1
    ) {
      emit({
        kind: 'error',
        content: t('rallyroom.resume.invalid', 'Enter a game ID and a positive frame number.'),
      })
      return
    }
    dispatch(
      startCountdown(
        false,
        {
          onSuccess: () => {},
          onError: () =>
            emit({
              kind: 'error',
              content: t(
                'rallyroom.resume.failed',
                'Check the recording and frame. Match the original host, map, teams, seats, races and computers. Everyone must be ready and recovery enabled.',
              ),
            }),
        },
        { sourceGameId: args.gameId, resumeFrame },
      ),
    )
  },
})
