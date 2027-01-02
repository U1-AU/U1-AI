import SwiftUI
import WidgetKit

// Static launcher only: no app groups, pairing access, network, or background work.
private struct LaunchEntry: TimelineEntry {
    let date: Date
}

private struct LaunchProvider: TimelineProvider {
    func placeholder(in context: Context) -> LaunchEntry { LaunchEntry(date: Date()) }
    func getSnapshot(in context: Context, completion: @escaping (LaunchEntry) -> Void) {
        completion(LaunchEntry(date: Date()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<LaunchEntry>) -> Void) {
        completion(Timeline(entries: [LaunchEntry(date: Date())], policy: .never))
    }
}

private struct LaunchView: View {
    var entry: LaunchEntry
    private var content: some View {
        VStack(alignment: .leading, spacing: 8) {
            Image("U1Mark")
                .resizable()
                .scaledToFit()
                .frame(width: 40, height: 40)
                .accessibilityHidden(true)
            Spacer(minLength: 2)
            Text("U1 AI")
                .font(.headline.bold())
                .foregroundStyle(.white)
            Text("Open companion")
                .font(.caption)
                .foregroundStyle(.white.opacity(0.82))
        }
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Open U1 AI Companion")
    }
    var body: some View {
        if #available(iOS 17.0, *) {
            content.containerBackground(for: .widget) {
                Color(red: 0.035, green: 0.07, blue: 0.15)
            }
        } else {
            content.background(Color(red: 0.035, green: 0.07, blue: 0.15))
        }
    }
}

@main
struct U1QuickLaunchWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "au.u1ai.companion.quicklaunch", provider: LaunchProvider()) { entry in
            LaunchView(entry: entry)
        }
        .configurationDisplayName("U1 AI Quick Launch")
        .description("Open your native companion. No chat or account data is shown.")
        .supportedFamilies([.systemSmall])
    }
}
