package au.u1ai.companion;

public final class WidgetActionPolicyTest {
    public static void main(String[] args) {
        for (int mask = 0; mask < 16; mask++) {
            boolean paired = (mask & 1) != 0, busy = (mask & 2) != 0,
                working = (mask & 4) != 0, draft = (mask & 8) != 0;
            boolean expected = mask == 1;
            if (WidgetActionPolicy.canSelectNewChat(paired, busy, working, draft) != expected)
                throw new AssertionError("Unsafe widget navigation for mask " + mask);
        }
        if (WidgetActionPolicy.OPEN.equals(WidgetActionPolicy.NEW_CHAT))
            throw new AssertionError("Widget actions must have distinct identities");
        System.out.println("Widget navigation preserves pairing, drafts and in-progress work in all 16 cases");
    }
}
