import SwiftUI

@MainActor final class CompanionModel: ObservableObject {
    @Published var address = ""
    @Published var fingerprint = ""
    @Published var code = ""
    @Published var composer = ""
    @Published var selected = ""
    @Published private(set) var paired = false
    @Published private(set) var busy = false
    @Published private(set) var message = "Pair with your U1 AI computer."
    @Published private(set) var view: PhoneView?
    private var client: PhoneClient?
    private var currentChat: String?
    private var loaded = false

    func load() async {
        guard !loaded else { return }; loaded = true
        await perform {
            if let saved = try PairingStore.read() {
                client = try PhoneClient(pairing: saved)
                paired = true
                try await update()
            }
        }
    }

    func pair() async {
        await perform {
            let next = try PhoneClient(origin: address, pin: fingerprint)
            let enteredCode = code; code = ""
            let credentials = try await next.pair(code: enteredCode)
            let connected = try PhoneClient(pairing: credentials)
            do {
                let initial = try await connected.view(chat: nil)
                try PairingStore.save(credentials)
                client = connected; paired = true
                view = initial; selected = ""; currentChat = nil
                message = "\(initial.computer) · Connected"
                address = ""; fingerprint = ""
            } catch {
                _ = try? await connected.leave()
                throw error
            }
        }
    }
    func open() async {
        await perform {
            currentChat = selected.isEmpty ? nil : selected
            view = nil
            try await update()
        }
    }
    func refresh() async { await perform { try await update() } }
    func send() async {
        guard let client = client, let view = view, view.chat?.working != true,
              UUID(uuidString: view.pairingId) != nil else {
            message = "Refresh, then wait for the current answer to finish."; return
        }
        let text = composer.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, text.utf16.count <= 20_000 else {
            message = "Write a message of 1–20,000 characters."; return
        }
        await perform {
            let id = try await client.ask(pairingId: view.pairingId, chat: currentChat, text: text)
            composer = ""; currentChat = id; selected = id; self.view = nil
            try await update()
        }
    }
    func stop() async {
        guard let client = client, let chat = currentChat else { return }
        await perform { try await client.stop(chat: chat); try await update() }
    }
    func disconnect() async {
        guard let client = client else { return }
        await perform { try await client.leave(); try PairingStore.clear(); reset("Disconnected.") }
    }
    func forget() async {
        await perform {
            try PairingStore.clear()
            reset("Local credential removed. Revoke the old phone on your computer too.")
        }
    }
    private func update() async throws {
        guard let client = client else { throw MobileError.invalid }
        let received = try await client.view(chat: currentChat)
        guard UUID(uuidString: received.pairingId) != nil else { throw MobileError.invalid }
        view = received
        currentChat = received.chat?.id
        selected = currentChat ?? ""
        message = "\(received.computer) · " + (received.chat?.working == true ? "Working — refresh for results" : "Connected")
    }
    private func reset(_ detail: String) {
        paired = false; client = nil; view = nil; currentChat = nil; composer = ""; selected = ""; message = detail
    }
    private func perform(_ work: () async throws -> Void) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do { try await work() }
        catch MobileError.refused(401) {
            do { try PairingStore.clear(); reset("The computer removed this phone. Pair again.") }
            catch { message = MobileError.secureStore.localizedDescription }
        } catch let error as MobileError { message = error.localizedDescription }
        catch {
            message = "Connection failed. Check Wi-Fi, the computer's certificate and local-network permission. Check the computer before retrying a send."
        }
    }
}

@main struct U1CompanionApp: App {
    @StateObject private var model = CompanionModel()
    @Environment(\.scenePhase) private var phase
    @State private var confirmPair = false
    @State private var confirmDisconnect = false
    @State private var confirmForget = false
    var body: some Scene {
        WindowGroup {
            NavigationStack {
                ScrollView {
                    if phase == .active {
                        VStack(alignment: .leading, spacing: 18) {
                            HStack(spacing: 10) {
                                Image("U1Mark").resizable().scaledToFit().frame(width: 38, height: 38).clipShape(RoundedRectangle(cornerRadius: 9)).accessibilityHidden(true)
                                Text("U1 AI").font(.largeTitle.bold()).foregroundStyle(Color.cyan)
                            }
                            Text(model.paired ? "Native nearby workspace" : "Native nearby companion").font(.headline)
                            Text(model.message).foregroundStyle(Color.cyan).accessibilityIdentifier("status")
                            if model.paired { workspace } else { pairing }
                            if model.busy { ProgressView("Working…") }
                        }.padding().frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        Text("Private workspace").font(.title2).padding()
                    }
                }.background(Color(red: 9/255, green: 24/255, blue: 44/255))
                    .preferredColorScheme(.dark)
                    .task { await model.load() }
                    .alert("Verify your computer", isPresented: $confirmPair) {
                        Button("Pair") { Task { await model.pair() } }
                        Button("Cancel", role: .cancel) {}
                    } message: {
                        Text("Only pair if you read this exact fingerprint directly from U1 on the computer.\n\n\(model.fingerprint)")
                    }
                    .alert("Remove this phone?", isPresented: $confirmDisconnect) {
                        Button("Disconnect", role: .destructive) { Task { await model.disconnect() } }
                        Button("Cancel", role: .cancel) {}
                    } message: { Text("Revokes the pairing on your computer and removes the local Keychain credential.") }
                    .alert("Forget local pairing?", isPresented: $confirmForget) {
                        Button("Forget", role: .destructive) { Task { await model.forget() } }
                        Button("Cancel", role: .cancel) {}
                    } message: { Text("Also revoke this phone in desktop Settings. Use this if the computer is unavailable or its certificate changed.") }
            }
        }
    }
    private var pairing: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("On your computer enable Settings → Phone, create a pairing code, and verify the certificate fingerprint.")
            TextField("https://192.168.x.x:4322", text: $model.address)
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(.roundedBorder)
            TextField("SHA-256 certificate fingerprint", text: $model.fingerprint)
                .textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(.roundedBorder)
            SecureField("Eight-digit code", text: $model.code).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
            Button("Pair securely") { confirmPair = true }.buttonStyle(.borderedProminent).disabled(model.busy)
            Button("Forget local pairing", role: .destructive) { confirmForget = true }.disabled(model.busy)
            Text("No cloud login, desktop credentials or certificate bypass.").font(.caption)
        }
    }
    private var workspace: some View {
        VStack(alignment: .leading, spacing: 14) {
            Picker("Conversation", selection: $model.selected) {
                Text("New chat").tag("")
                ForEach(model.view?.chats ?? []) { Text($0.title).tag($0.id) }
            }
            HStack {
                Button("Open") { Task { await model.open() } }
                Button("Refresh") { Task { await model.refresh() } }
            }.buttonStyle(.bordered).disabled(model.busy)
            ForEach(model.view?.chat?.messages ?? []) { item in
                VStack(alignment: .leading, spacing: 4) {
                    Text(item.role == "user" ? "You" : "U1 AI").font(.caption.bold()).foregroundStyle(Color.cyan)
                    Text(item.text).textSelection(.enabled).privacySensitive()
                    if item.error != nil { Text("Message failed. Review on your computer.").font(.caption) }
                }
            }
            TextField("Ask U1 AI", text: $model.composer, axis: .vertical).lineLimit(2...5)
                .textFieldStyle(.roundedBorder).privacySensitive()
            HStack {
                Button("Send") { Task { await model.send() } }.buttonStyle(.borderedProminent)
                Button("Stop answer") { Task { await model.stop() } }.buttonStyle(.bordered)
            }.disabled(model.busy || model.selected != (model.view?.chat?.id ?? ""))
            Button("Disconnect", role: .destructive) { confirmDisconnect = true }.disabled(model.busy)
            Button("Forget local pairing", role: .destructive) { confirmForget = true }.disabled(model.busy)
            Text("Tool approvals stay on the desktop. Refresh to see answers. No offline transcript storage.").font(.caption)
        }
    }
}
