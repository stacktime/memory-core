import { audit } from './db.mjs'

export function planWorkspaceMigration(db, { cwdBySession = new Map(), fallback = '' } = {}) {
  const episodes = db
    .prepare("SELECT id, conversation_id, channel FROM episode WHERE workspace_key = ''")
    .all()
  const inboxConversations = db
    .prepare("SELECT DISTINCT conversation_id, channel FROM inbox WHERE workspace_key = ''")
    .all()

  const byWorkspace = {}
  const updates = []
  const unmapped = []
  for (const episode of episodes) {
    const target = cwdBySession.get(episode.conversation_id) ?? (fallback || null)
    if (!target) {
      unmapped.push(episode)
      continue
    }
    byWorkspace[target] = (byWorkspace[target] ?? 0) + 1
    updates.push({ id: episode.id, conversationId: episode.conversation_id, workspaceKey: target })
  }

  const inboxUpdates = []
  const unmappedInbox = []
  for (const conversation of inboxConversations) {
    const target = cwdBySession.get(conversation.conversation_id) ?? (fallback || null)
    if (!target) {
      unmappedInbox.push(conversation)
      continue
    }
    inboxUpdates.push({
      conversationId: conversation.conversation_id,
      channel: conversation.channel,
      workspaceKey: target,
    })
  }

  return {
    episodes: {
      total: episodes.length,
      mapped: updates.length,
      unmapped: unmapped.length,
      byWorkspace,
    },
    inbox: {
      total: inboxConversations.length,
      mapped: inboxUpdates.length,
      unmapped: unmappedInbox.length,
    },
    updates,
    inboxUpdates,
    unmappedConversations: [...new Set(unmapped.map((e) => e.conversation_id))],
    unmappedInboxConversations: [...new Set(unmappedInbox.map((c) => c.conversation_id))],
  }
}

export function applyWorkspaceMigration(db, plan) {
  const updateEpisode = db.prepare(
    "UPDATE episode SET workspace_key = ?, updated_at = ? WHERE id = ? AND workspace_key = ''",
  )
  const updateInbox = db.prepare(
    "UPDATE inbox SET workspace_key = ? WHERE conversation_id = ? AND channel = ? AND workspace_key = ''",
  )
  db.exec('BEGIN')
  try {
    const now = Date.now()
    let episodes = 0
    for (const item of plan.updates) {
      const result = updateEpisode.run(item.workspaceKey, now, item.id)
      episodes += result.changes
    }
    let inbox = 0
    for (const item of plan.inboxUpdates) {
      const result = updateInbox.run(item.workspaceKey, item.conversationId, item.channel)
      inbox += result.changes
    }
    // 旧摘要没有可靠的工作区归属，删除后由下一次批次重建。
    db.exec('DELETE FROM digest')
    audit(db, 'migrate_workspaces', 'migration', {
      episodes,
      inbox,
      byWorkspace: plan.episodes.byWorkspace,
    })
    db.exec('COMMIT')
    return { episodes, inbox }
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
