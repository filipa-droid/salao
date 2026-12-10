import SwiftUI

@main
struct SalaoApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var web = WebController()

    var body: some Scene {
        WindowGroup {
            WebContainer(controller: web)
                .ignoresSafeArea()
                .background(Color("LaunchBackground").ignoresSafeArea())
        }
        .onChange(of: scenePhase) { phase in
            // Every time the app goes to the background, keep a daily copy of the data
            // in the Files app (On My iPhone › Agenda › Cópias automáticas).
            if phase == .background { web.autoBackup() }
        }
    }
}

struct WebContainer: UIViewRepresentable {
    let controller: WebController
    func makeUIView(context: Context) -> UIView { controller.webView }
    func updateUIView(_ uiView: UIView, context: Context) {}
}
