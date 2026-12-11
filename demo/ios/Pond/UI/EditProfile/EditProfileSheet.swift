import AVFoundation
import PhotosUI
import SwiftUI
import UIKit

/// The topics a profile can have as interests, in the server's order (demo/server/API.md).
private let topics = ["film", "pottery", "succulents", "cycling", "coffee", "knitting"]

/// From a row's label to its value, as the kit's Edit Profile sets them (32 and 124).
private let labelWidth: CGFloat = 92

/// Edit profile, as the kit's 7.4: its sheet over the profile, whose top stays 104 under the status
/// bar, 24 from the handle to the content and 32 under it; the 78 photo with Change profile photo
/// centred under it in Primary Button/Small (and Pond's Remove after it), a line, then rows of a label
/// in Greyscale/500 and its value in Greyscale/900, both 14/24, a Greyscale/100 line 12 under each
/// value and the rows 12 below it, 48 apart; Private Information in 16/20 semibold 32 below. Pond's
/// rows: Name, Username, Bio, Interests (chips, up to five), the stall's switch; Phone and Birthday,
/// which opens a date dialog and has its own Remove. Cancel and Save stay at the bottom, the sheet's
/// 48 high buttons; what scrolls above them fades out at its edges rather than being cut.
///
/// The photo is taken with the camera (asking for its permission first) or chosen in the system's
/// photo picker, and kept on this phone. The bio's clear button has no id, text or label, on purpose
/// (demo/TRAITS.md). [vm] is a new one each time the sheet opens: what a cancelled one held does not
/// come back.
struct EditProfileSheet: View {
    let vm: EditProfileViewModel
    let onDismiss: () -> Void
    let onSaved: (Me) -> Void

    /// The photo menu's cover, there until its card has slid away; [photoMenu] is the card.
    @State private var photoMenuCover = false
    @State private var photoMenu = false
    /// What the photo menu's choice opens once the menu has gone: one sheet at a time.
    @State private var afterPhotoMenu: (() -> Void)?
    @State private var birthdayDialog = false
    @State private var camera = false
    @State private var picker = false
    @State private var picked: PhotosPickerItem?

    var body: some View {
        let state = vm.state
        // The kit's sheet starts 104 under the status bar; its content takes the rest.
        let height = pondSheetMaxContentHeight(contentTop: 24, contentBottom: 32) - 80
        PondBottomSheet(onDismissRequest: onDismiss, testTag: "edit_profile", contentTop: 24, contentBottom: 32) {
            VStack(spacing: 0) {
                if let me = state.me {
                    FadingScroll {
                        form(state, me)
                    }
                    Spacer().frame(height: 24)
                    HStack(spacing: PondSpacing.m) {
                        SecondaryButton(
                            text: tr("common", "common_cancel"),
                            onClick: onDismiss,
                            testTag: "edit_profile_cancel",
                            height: PondSpacing.controlHeightSmall
                        )
                        PrimaryButton(
                            text: tr("edit_profile", "edit_profile_save"),
                            onClick: { vm.save(onSaved: onSaved) },
                            testTag: "edit_profile_save",
                            loading: state.saving,
                            height: PondSpacing.controlHeightSmall
                        )
                    }
                } else if state.loading {
                    LoadingState(testTag: "edit_profile_loading")
                } else {
                    ErrorState(
                        onRetry: vm.load,
                        testTag: "edit_profile_load_error",
                        retryTestTag: "edit_profile_retry",
                        message: state.loadError
                    )
                    .frame(maxHeight: .infinity)
                }
            }
            .frame(height: height)
        }
        .pondDialog(isPresented: $photoMenuCover, onDismiss: {
            afterPhotoMenu?()
            afterPhotoMenu = nil
        }) {
            CoverSheet(isPresented: $photoMenu, onGone: { photoMenuCover = false }) {
                photoMenuSheet
            }
        }
        .pondDialog(isPresented: $birthdayDialog) {
            BirthdayDialog(
                initial: state.birthday,
                onDismiss: { birthdayDialog = false },
                onConfirm: {
                    birthdayDialog = false
                    vm.setBirthday($0)
                }
            )
        }
        .photosPicker(isPresented: $picker, selection: $picked, matching: .images)
        .onChange(of: picked) { _, item in
            guard let item else { return }
            picked = nil
            Task {
                if let data = try? await item.loadTransferable(type: Data.self) { vm.photoChosen(data) }
            }
        }
        .fullScreenCover(isPresented: $camera) {
            CameraPicker(onPhoto: vm.photoTaken, onDone: { camera = false })
                .ignoresSafeArea()
        }
    }

    @ViewBuilder
    private func form(_ state: EditProfileState, _ me: Me) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            PhotoBlock(
                state: state,
                serverAvatar: me.avatar,
                onChange: {
                    photoMenu = true
                    photoMenuCover = true
                },
                onRemove: vm.removePhoto
            )
            Spacer().frame(height: 24)
            RowLine()
            Spacer().frame(height: 24)
            VStack(alignment: .leading, spacing: 12) {
                FieldRow(
                    label: tr("edit_profile", "edit_profile_name"),
                    value: state.name,
                    onValueChange: vm.setName,
                    placeholder: tr("edit_profile", "edit_profile_empty"),
                    testTag: "edit_profile_name",
                    error: state.nameMissing ? tr("edit_profile", "edit_profile_name_missing") : nil,
                    errorTestTag: "edit_profile_name_error"
                )
                ValueRow(label: tr("edit_profile", "edit_profile_username"), value: me.handle, testTag: "edit_profile_username")
                FieldRow(
                    label: tr("edit_profile", "edit_profile_bio"),
                    value: state.bio,
                    onValueChange: vm.setBio,
                    placeholder: tr("edit_profile", "edit_profile_empty"),
                    testTag: "edit_profile_bio",
                    singleLine: false,
                    onClear: state.bio.isEmpty ? nil : { vm.setBio("") }
                )
                InterestsRow(selected: state.interests, onToggle: vm.toggleInterest)
                ShowStallRow(checked: state.showStall, onChange: vm.setShowStall)
            }
            Spacer().frame(height: 32)
            Text(tr("edit_profile", "edit_profile_private"))
                .pondText(PondType.titleLarge)
                .foregroundStyle(PondColors.textPrimary)
                .accessibilityIdentifier("edit_profile_private")
            Spacer().frame(height: 24)
            VStack(alignment: .leading, spacing: 12) {
                ValueRow(label: tr("edit_profile", "edit_profile_phone"), value: phoneText(me.phone), testTag: "edit_profile_phone")
                BirthdayRow(
                    birthday: state.birthday.map(BirthdayCalendar.shown),
                    onOpen: { birthdayDialog = true },
                    onRemove: { vm.setBirthday(nil) }
                )
            }
            if state.saveFailed {
                Text(state.saveError ?? tr("common", "common_error_network"))
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.error)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 16)
                    .accessibilityIdentifier("edit_profile_error")
            }
        }
    }

    /// Take a photo and Choose from your photos, 7.3's rows; a choice opens once the menu has gone.
    private var photoMenuSheet: some View {
        PondBottomSheet(onDismissRequest: { photoMenu = false }, testTag: "edit_profile_photo_menu", contentTop: 32, contentBottom: 32) {
            VStack(alignment: .leading, spacing: 16) {
                PondMenuRow(
                    icon: Image(decorative: "ic_camera"),
                    text: tr("edit_profile", "edit_profile_take_photo"),
                    onClick: { closePhotoMenu(then: takePhoto) },
                    testTag: "edit_profile_take_photo"
                )
                PondMenuRow(
                    icon: Image(decorative: "ic_image"),
                    text: tr("edit_profile", "edit_profile_choose_photo"),
                    onClick: { closePhotoMenu(then: { picker = true }) },
                    testTag: "edit_profile_choose_photo",
                    divider: false
                )
            }
        }
    }

    private func closePhotoMenu(then next: @escaping () -> Void) {
        afterPhotoMenu = next
        photoMenu = false
    }

    /// The camera, once its permission is given: asked for the first time (the system's dialog), and
    /// refused, the line under the photo says how to allow it.
    private func takePhoto() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            openCamera()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                Task { @MainActor in
                    if granted { openCamera() } else { vm.cameraDenied() }
                }
            }
        default:
            vm.cameraDenied()
        }
    }

    private func openCamera() {
        // A simulator opens the system camera too, with no picture to take: Cancel comes back here.
        if UIImagePickerController.isSourceTypeAvailable(.camera) { camera = true }
    }
}

/// The seed's phones are seven digits, shown as 555-0101.
private func phoneText(_ phone: String) -> String {
    phone.count == 7 ? "\(phone.prefix(3))-\(phone.dropFirst(3))" : phone
}

private struct PhotoBlock: View {
    let state: EditProfileState
    let serverAvatar: String
    let onChange: () -> Void
    let onRemove: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            ProfileAvatar(
                photo: state.photo,
                serverPath: serverAvatar,
                size: 78,
                contentDescription: tr("edit_profile", "edit_profile_photo"),
                testTag: "edit_profile_photo"
            )
            Spacer().frame(height: 16)
            // Change profile photo in the middle, as the kit has it alone; Remove 24 after it, and as much
            // left empty before it (hidden, out of the tree too) to keep Change in the middle.
            HStack(spacing: 24) {
                if state.photo != .removed {
                    Text(tr("edit_profile", "edit_profile_remove")).pondText(PondType.buttonSmall).hidden()
                }
                TextLink(text: tr("edit_profile", "edit_profile_change_photo"), onClick: onChange, testTag: "edit_profile_change_photo", color: PondColors.primaryText)
                if state.photo != .removed {
                    TextLink(text: tr("edit_profile", "edit_profile_remove"), onClick: onRemove, testTag: "edit_profile_remove_photo", color: PondColors.error)
                }
            }
            if state.cameraDenied {
                Text(tr("edit_profile", "edit_profile_camera_denied"))
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.error)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)
                    .accessibilityIdentifier("edit_profile_camera_denied")
            }
        }
        .frame(maxWidth: .infinity)
    }
}

/// A link in the kit's Button/Small (Inter Bold 13/20), as its "Change profile photo".
private struct TextLink: View {
    let text: String
    let onClick: () -> Void
    let testTag: String
    let color: Color

    var body: some View {
        Button(action: onClick) {
            Text(text)
                .pondText(PondType.buttonSmall)
                .foregroundStyle(color)
                .contentShape(PondShapes.rounded(PondShapes.small))
        }
        .buttonStyle(PondPressStyle())
        .accessibilityIdentifier(testTag)
    }
}

private struct RowLine: View {
    var body: some View {
        PondColors.divider
            .frame(height: 1)
            .frame(maxWidth: .infinity)
            .accessibilityHidden(true)
    }
}

/// A row's label, 92 wide in Greyscale/500 14/24.
private struct RowLabel: View {
    let text: String

    var body: some View {
        Text(text)
            .pondText(PondType.textLarge)
            .foregroundStyle(PondColors.textSecondary)
            .frame(width: labelWidth, alignment: .leading)
    }
}

/// The value's side of a row: [content], and the Greyscale/100 line 12 under it, on the row's bottom
/// edge as the kit's 36 high rows have it.
private struct ValueColumn<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            content()
                .frame(minHeight: 24, alignment: .leading)
            Spacer().frame(height: 11)
            RowLine()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Fades what scrolls out at the top and bottom over 24, where there is more to scroll to.
private struct FadingScroll<Content: View>: View {
    @ViewBuilder let content: () -> Content

    @State private var viewport: CGFloat = 0
    @State private var top: CGFloat = 0
    @State private var bottom: CGFloat = 0

    var body: some View {
        let fadeTop = top < 0
        let fadeBottom = bottom > viewport + 0.5
        ScrollView {
            content()
                .onGeometryChange(for: CGRect.self, of: { $0.frame(in: .scrollView) }) {
                    top = $0.minY
                    bottom = $0.maxY
                }
        }
        .scrollIndicators(.hidden)
        .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { viewport = $0 }
        // Only the mask's alpha counts.
        .mask {
            VStack(spacing: 0) {
                LinearGradient(colors: [fadeTop ? .clear : PondColors.surface, PondColors.surface], startPoint: .top, endPoint: .bottom)
                    .frame(height: 24)
                PondColors.surface
                LinearGradient(colors: [PondColors.surface, fadeBottom ? .clear : PondColors.surface], startPoint: .top, endPoint: .bottom)
                    .frame(height: 24)
            }
        }
    }
}

/// A row that is a text field: the label is drawn inside the row, and the field is labelled with it,
/// so the field is found by its label. A tap anywhere on the row puts the focus in the field.
private struct FieldRow: View {
    let label: String
    let value: String
    let onValueChange: (String) -> Void
    let placeholder: String
    let testTag: String
    var singleLine: Bool = true
    var error: String? = nil
    var errorTestTag: String? = nil
    /// The clear button at the end of the row, while there is something to clear.
    var onClear: (() -> Void)? = nil

    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 0) {
                RowLabel(text: label)
                    .accessibilityHidden(true)
                ValueColumn {
                    HStack(spacing: 8) {
                        TextField(
                            "",
                            text: Binding(get: { value }, set: { onValueChange($0) }),
                            prompt: Text(placeholder).foregroundColor(PondColors.textSecondary),
                            axis: singleLine ? .horizontal : .vertical
                        )
                        .lineLimit(singleLine ? 1 ... 1 : 1 ... 4)
                        .font(PondType.textLarge.font)
                        .foregroundStyle(PondColors.textPrimary)
                        .tint(PondColors.primary)
                        .textInputAutocapitalization(.sentences)
                        .focused($focused)
                        .accessibilityLabel(label)
                        .accessibilityIdentifier(testTag)
                        if let onClear {
                            ClearButton(onClick: onClear)
                        }
                    }
                }
            }
            .contentShape(Rectangle())
            .onTapGesture { focused = true }
            if let error {
                Text(error)
                    .pondText(PondType.bodySmall)
                    .foregroundStyle(PondColors.error)
                    .padding(.leading, labelWidth)
                    .padding(.top, 4)
                    .tagIf(errorTestTag)
            }
        }
    }
}

/// A row that cannot be changed here: the handle, the phone.
private struct ValueRow: View {
    let label: String
    let value: String
    let testTag: String

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            RowLabel(text: label)
            ValueColumn {
                Text(value)
                    .pondText(PondType.textLarge)
                    .foregroundStyle(PondColors.textPrimary)
                    .accessibilityIdentifier(testTag)
            }
        }
    }
}

/// Clears the bio: an icon alone, with no id, text or label (demo/TRAITS.md).
private struct ClearButton: View {
    let onClick: () -> Void

    var body: some View {
        Button(action: onClick) {
            Image(decorative: "ic_close")
                .renderingMode(.template)
                .resizable()
                .foregroundStyle(PondColors.textTertiary)
                .frame(width: 16, height: 16)
                .frame(width: 24, height: 24)
                .contentShape(Circle())
        }
        .buttonStyle(PondPressStyle())
    }
}

private struct InterestsRow: View {
    let selected: [String]
    let onToggle: (String) -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            RowLabel(text: tr("edit_profile", "edit_profile_interests"))
            ValueColumn {
                VStack(alignment: .leading, spacing: 8) {
                    FlowLayout(spacing: 8) {
                        ForEach(topics, id: \.self) { topic in
                            let on = selected.contains(topic)
                            PondChip(
                                text: topicName(topic),
                                selected: on,
                                onSelectedChange: { _ in onToggle(topic) },
                                testTag: "edit_profile_interest",
                                enabled: on || selected.count < maxInterests
                            )
                        }
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("edit_profile_interests")
                    Text(tr("edit_profile", "edit_profile_interests_count", selected.count, maxInterests))
                        .pondText(PondType.bodySmall)
                        .foregroundStyle(PondColors.textTertiary)
                        .accessibilityIdentifier("edit_profile_interests_count")
                }
            }
        }
    }
}

private func topicName(_ topic: String) -> String {
    switch topic {
    case "film": tr("edit_profile", "edit_profile_topic_film")
    case "pottery": tr("edit_profile", "edit_profile_topic_pottery")
    case "succulents": tr("edit_profile", "edit_profile_topic_succulents")
    case "cycling": tr("edit_profile", "edit_profile_topic_cycling")
    case "coffee": tr("edit_profile", "edit_profile_topic_coffee")
    case "knitting": tr("edit_profile", "edit_profile_topic_knitting")
    default: topic
    }
}

/// Android's FlowRow: [spacing] between items and between rows, each row as full as it will go.
private struct FlowLayout: Layout {
    let spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = rows(width: proposal.width ?? .infinity, subviews: subviews)
        let height = rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0))
        let width = rows.map(\.width).max() ?? 0
        return CGSize(width: proposal.width ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(width: bounds.width, subviews: subviews) {
            var x = bounds.minX
            for index in row.indices {
                let size = subviews[index].sizeThatFits(.unspecified)
                subviews[index].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row {
        var indices: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func rows(width: CGFloat, subviews: Subviews) -> [Row] {
        var rows: [Row] = []
        var row = Row()
        for (index, subview) in subviews.enumerated() {
            let size = subview.sizeThatFits(.unspecified)
            if !row.indices.isEmpty && row.width + spacing + size.width > width {
                rows.append(row)
                row = Row()
            }
            row.width += (row.indices.isEmpty ? 0 : spacing) + size.width
            row.height = max(row.height, size.height)
            row.indices.append(index)
        }
        if !row.indices.isEmpty { rows.append(row) }
        return rows
    }
}

/// Whether the user's own page shows their stall: a switch in Primary, kept on this phone.
private struct ShowStallRow: View {
    let checked: Bool
    let onChange: (Bool) -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            RowLabel(text: tr("edit_profile", "edit_profile_stall"))
            ValueColumn {
                HStack(spacing: 0) {
                    Text(tr("edit_profile", "edit_profile_stall_show"))
                        .pondText(PondType.textLarge)
                        .foregroundStyle(PondColors.textPrimary)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    // The system's switch at three quarters, so the row keeps the kit's 24 high line.
                    Toggle("", isOn: Binding(get: { checked }, set: onChange))
                        .labelsHidden()
                        .tint(PondColors.primary)
                        .scaleEffect(0.75)
                        .frame(width: 40, height: 24)
                        .accessibilityIdentifier("edit_profile_show_stall")
                }
            }
        }
    }
}

private struct BirthdayRow: View {
    let birthday: String?
    let onOpen: () -> Void
    let onRemove: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            RowLabel(text: tr("edit_profile", "edit_profile_birthday"))
            ValueColumn {
                HStack(spacing: 0) {
                    Button(action: onOpen) {
                        Text(birthday ?? tr("edit_profile", "edit_profile_empty"))
                            .pondText(PondType.textLarge)
                            .foregroundStyle(birthday != nil ? PondColors.textPrimary : PondColors.textSecondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentShape(PondShapes.rounded(PondShapes.small))
                    }
                    .buttonStyle(PondPressStyle())
                    .accessibilityIdentifier("edit_profile_birthday")
                    if birthday != nil {
                        TextLink(text: tr("edit_profile", "edit_profile_remove"), onClick: onRemove, testTag: "edit_profile_remove_birthday", color: PondColors.error)
                    }
                }
            }
        }
    }
}

/// The system's camera, for one photo.
private struct CameraPicker: UIViewControllerRepresentable {
    let onPhoto: (UIImage) -> Void
    let onDone: () -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker

        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.onPhoto(image) }
            parent.onDone()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.onDone() }
    }
}

/// A PondBottomSheet over Edit Profile's, as Android's photo menu is over its sheet. The system's sheet
/// presented from Edit Profile's moves Edit Profile down out of sight, and one presented from a clear
/// cover leaves the App out of the tree; so the card is drawn in pondDialog's cover, which holds it
/// alone in the tree, with the scrim and the slide of a sheet: up as it opens, down as it goes (a tap
/// on the scrim, a choice, or a drag down past a third of its height), then [onGone].
private struct CoverSheet<Sheet: View>: View {
    @Binding var isPresented: Bool
    let onGone: () -> Void
    @ViewBuilder let sheet: () -> Sheet

    @State private var up = false
    @State private var drag: CGFloat = 0
    @State private var height: CGFloat = 0

    var body: some View {
        ZStack(alignment: .bottom) {
            PondColors.scrim
                .opacity(up ? 1 : 0)
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture { isPresented = false }
                .accessibilityHidden(true)
            if up {
                sheet()
                    .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { height = $0 }
                    .offset(y: drag)
                    .gesture(
                        DragGesture()
                            .onChanged { drag = max(0, $0.translation.height) }
                            .onEnded { value in
                                if value.translation.height > height / 3 || value.predictedEndTranslation.height > height {
                                    isPresented = false
                                } else {
                                    withAnimation(.spring(duration: 0.3)) { drag = 0 }
                                }
                            }
                    )
                    .transition(.move(edge: .bottom))
            }
        }
        .onAppear { withAnimation(.easeOut(duration: 0.3)) { up = true } }
        .onChange(of: isPresented) { _, now in
            guard !now else { return }
            withAnimation(.easeIn(duration: 0.25)) { up = false } completion: { onGone() }
        }
    }
}
