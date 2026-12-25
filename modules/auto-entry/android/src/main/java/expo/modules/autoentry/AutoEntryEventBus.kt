package expo.modules.autoentry

/** 原生层与 JS 之间的有界内存事件队列（最多 50 条，不落盘）；JS 未订阅时暂存，订阅时冲刷。 */
object AutoEntryEventBus {
  private const val MAX_QUEUE = 50
  private val queue = ArrayDeque<Map<String, Any?>>()
  private var listener: ((Map<String, Any?>) -> Unit)? = null

  @Synchronized
  fun emit(event: Map<String, Any?>) {
    val current = listener
    if (current != null) {
      current(event)
    } else {
      if (queue.size >= MAX_QUEUE) queue.removeFirst()
      queue.addLast(event)
    }
  }

  @Synchronized
  fun attach(newListener: (Map<String, Any?>) -> Unit) {
    listener = newListener
    while (queue.isNotEmpty()) newListener(queue.removeFirst())
  }

  @Synchronized
  fun detach() {
    listener = null
  }

  @Synchronized
  fun drain(): List<Map<String, Any?>> {
    val events = queue.toList()
    queue.clear()
    return events
  }
}
