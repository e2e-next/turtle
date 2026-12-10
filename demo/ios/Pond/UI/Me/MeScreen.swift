import SwiftUI

/// The Me tab: the signed-in user's own page, the kit's Profile - Account Owner (UI/Profile/). [vm]
/// belongs to TabModels, so the page and where it was read to outlive a switch of tabs.
struct MeScreen: View {
    let vm: ProfileViewModel

    var body: some View {
        ProfileScreen(vm: vm, userId: nil)
    }
}
