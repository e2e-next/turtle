import Foundation
import Observation
import UIKit

/// The most interests a profile takes, as the server allows.
let maxInterests = 5

struct EditProfileState {
    /// The user as GET /me gave them; nil until it answers.
    var me: Me? = nil
    var loading = true
    /// GET /me failed: the server's text, or nil for no answer at all.
    var loadFailed = false
    var loadError: String? = nil
    var name = ""
    var bio = ""
    var interests: [String] = []
    /// A day at midnight UTC (BirthdayDialog's calendar).
    var birthday: Date? = nil
    var showStall = true
    var photo: ProfilePhoto = .server
    var nameMissing = false
    /// The camera was refused: the line under the photo says how to allow it.
    var cameraDenied = false
    var saving = false
    /// Save failed: the server's text, or nil for no answer at all.
    var saveFailed = false
    var saveError: String? = nil
}

/// Edit profile: the form starts from GET /me and what this phone keeps (the photo, the stall's
/// switch); Save sends name, bio, birthday (null once removed) and interests in one PUT /me/profile and
/// keeps the photo and the switch here.
@Observable
@MainActor
final class EditProfileViewModel {
    private(set) var state = EditProfileState()

    private let api: PondApi
    private let local: LocalProfile

    init(api: PondApi, local: LocalProfile) {
        self.api = api
        self.local = local
        load()
    }

    func load() {
        state.loading = true
        state.loadFailed = false
        state.loadError = nil
        Task {
            do {
                let me = try await api.me()
                state.me = me
                state.loading = false
                state.name = me.name
                state.bio = me.bio
                state.interests = me.interests
                state.birthday = me.birthday.flatMap(BirthdayCalendar.parse)
                state.showStall = local.showStall(me.id)
                state.photo = local.photo(me.id)
            } catch {
                state.loading = false
                state.loadFailed = true
                state.loadError = (error as? ApiError)?.message
            }
        }
    }

    func setName(_ name: String) {
        state.name = name
        state.nameMissing = false
    }

    func setBio(_ bio: String) { state.bio = bio }
    func setBirthday(_ birthday: Date?) { state.birthday = birthday }
    func setShowStall(_ show: Bool) { state.showStall = show }
    func removePhoto() { state.photo = .removed }
    func cameraDenied() { state.cameraDenied = true }

    /// Chooses or lets go of an interest; a sixth is not taken.
    func toggleInterest(_ topic: String) {
        if let index = state.interests.firstIndex(of: topic) {
            state.interests.remove(at: index)
        } else if state.interests.count < maxInterests {
            state.interests.append(topic)
        }
    }

    /// A photo just taken: kept aside until Save.
    func photoTaken(_ image: UIImage) {
        let file = local.stagedFile()
        Task {
            let written = await Task.detached { (try? image.jpegData(compressionQuality: 0.9)?.write(to: file)) != nil }.value
            if written {
                state.photo = .local(file)
                state.cameraDenied = false
            }
        }
    }

    /// A photo chosen in the system's photo picker: copied aside until Save.
    func photoChosen(_ data: Data) {
        let file = local.stagedFile()
        Task {
            let written = await Task.detached { (try? data.write(to: file)) != nil }.value
            if written { state.photo = .local(file) }
        }
    }

    func save(onSaved: @escaping (Me) -> Void) {
        let current = state
        guard let me = current.me, !current.saving else { return }
        if current.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            state.nameMissing = true
            return
        }
        state.saving = true
        state.saveFailed = false
        state.saveError = nil
        Task {
            do {
                let saved = try await api.replaceProfile(
                    ProfileChange(
                        name: current.name.trimmingCharacters(in: .whitespacesAndNewlines),
                        bio: current.bio.trimmingCharacters(in: .whitespacesAndNewlines),
                        birthday: current.birthday.map(BirthdayCalendar.wire),
                        interests: current.interests
                    )
                )
                local.savePhoto(me.id, current.photo)
                local.setShowStall(me.id, current.showStall)
                state.saving = false
                onSaved(saved)
            } catch {
                state.saving = false
                state.saveFailed = true
                state.saveError = (error as? ApiError)?.message
            }
        }
    }
}
