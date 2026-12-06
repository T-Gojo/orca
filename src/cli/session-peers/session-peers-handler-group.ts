import type { HandlerGroup } from '../dispatch/handler-group-manifest'

/** Fork: CLI handler group for `orca peers` (FORK.md §23). */
export const SESSION_PEERS_HANDLER_GROUP: HandlerGroup = {
  name: 'session-peers',
  keys: ['peers'],
  load: async () => (await import('./session-peers-handlers.js')).SESSION_PEERS_HANDLERS
}
