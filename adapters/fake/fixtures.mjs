// 20 条固定事件：覆盖 DSH 私聊、QQ 群、QQ 私聊，以及四类回忆线索。
const OFFSET = 480

function localAt(now, daysAgo, hour, minute = 0) {
  const shifted = now + OFFSET * 60_000
  const dayStart = Math.floor(shifted / 86_400_000) * 86_400_000 - OFFSET * 60_000
  return dayStart - daysAgo * 86_400_000 + hour * 3_600_000 + minute * 60_000
}

export function buildBatches(now = Date.now()) {
  return [
    {
      channel: 'dsh',
      conversationId: 'session-movie',
      conversationKind: 'private',
      messages: [
        { id: 'm1', role: 'user', text: '今天中午和小王去电影院看了流浪地球，挺好看的', ts: localAt(now, 2, 12, 10) },
        { id: 'm2', role: 'assistant', text: '听起来不错，你们更喜欢哪一段？', ts: localAt(now, 2, 12, 11) },
        { id: 'm3', role: 'user', text: '我觉得空间站那段最好，小王喜欢地面线', ts: localAt(now, 2, 12, 13) },
        { id: 'm4', role: 'assistant', text: '那下次可以再看一部同类型的。', ts: localAt(now, 2, 12, 14) },
      ],
    },
    {
      channel: 'dsh',
      conversationId: 'session-project',
      conversationKind: 'private',
      messages: [
        { id: 'p1', role: 'user', text: '我们继续做 DSH 记忆插件项目吧，先定 episode 表', ts: localAt(now, 1, 10, 5) },
        { id: 'p2', role: 'assistant', text: '好，episode 作为唯一事实源，向量和图都做派生索引。', ts: localAt(now, 1, 10, 6) },
        { id: 'p3', role: 'user', text: '决定先不上图，用 SQLite 关系表跑通四类查询', ts: localAt(now, 1, 10, 8) },
        { id: 'p4', role: 'assistant', text: '这个决定合理，等评测数据再决定要不要图。', ts: localAt(now, 1, 10, 9) },
      ],
    },
    {
      channel: 'qq',
      conversationId: 'group-123',
      conversationKind: 'group',
      messages: [
        { id: 'g1', role: 'user', text: '大家晚上好，今晚聚餐吗', ts: localAt(now, 1, 20, 0), sender: { channelId: 'qq-1', displayName: '小李' } },
        { id: 'g2', role: 'assistant', text: '我可以帮大家记一下时间和地点。', ts: localAt(now, 1, 20, 1) },
        { id: 'g3', role: 'user', text: '那就公司楼下咖啡馆，七点', ts: localAt(now, 1, 20, 3), sender: { channelId: 'qq-2', displayName: '小张' } },
      ],
    },
    {
      channel: 'qq',
      conversationId: 'private-456',
      conversationKind: 'private',
      messages: [
        { id: 'q1', role: 'user', text: '还记得上次和小王去电影院吗', ts: localAt(now, 0, 9, 0) },
        { id: 'q2', role: 'assistant', text: '记得，你们看了流浪地球。', ts: localAt(now, 0, 9, 1) },
      ],
    },
    {
      channel: 'dsh',
      conversationId: 'session-cafe',
      conversationKind: 'private',
      messages: [
        { id: 'c1', role: 'user', text: '我们在公司楼下咖啡馆聊了记忆插件的图谱方案', ts: localAt(now, 3, 15, 0) },
        { id: 'c2', role: 'assistant', text: '图谱先记录人物和时间关系，别急着上多跳。', ts: localAt(now, 3, 15, 1) },
        { id: 'c3', role: 'user', text: '嗯，先保留关系边和出处', ts: localAt(now, 3, 15, 2) },
        { id: 'c4', role: 'assistant', text: '好的，关系边都带 provenance。', ts: localAt(now, 3, 15, 3) },
      ],
    },
    {
      channel: 'dsh',
      conversationId: 'session-daily',
      conversationKind: 'private',
      messages: [
        { id: 'd1', role: 'user', text: '今天早上路上有点堵，到公司晚了十分钟', ts: localAt(now, 0, 8, 0) },
        { id: 'd2', role: 'assistant', text: '那今天先处理最要紧的事吧。', ts: localAt(now, 0, 8, 1) },
        { id: 'd3', role: 'user', text: '嗯，先把记忆插件的接口写完', ts: localAt(now, 0, 8, 2) },
      ],
    },
  ]
}

export function countMessages(batches) {
  return batches.reduce((n, b) => n + b.messages.length, 0)
}
