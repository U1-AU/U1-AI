package au.u1ai.companion;

/** Widget actions only navigate; never submit a chat, clear a draft, or bypass pairing. */
final class WidgetActionPolicy {
    static final String OPEN = "au.u1ai.companion.widget.OPEN";
    static final String NEW_CHAT = "au.u1ai.companion.widget.NEW_CHAT";

    private WidgetActionPolicy() {}

    static boolean canSelectNewChat(boolean paired, boolean busy, boolean working, boolean hasDraft) {
        return paired && !busy && !working && !hasDraft;
    }
}
