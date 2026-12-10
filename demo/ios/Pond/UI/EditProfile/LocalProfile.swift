import Foundation

/// The user's profile photo: the server's avatar, one taken or chosen on this phone, or none.
enum ProfilePhoto: Equatable {
    case server
    /// [stamp] tells two photos written to the same file apart.
    case local(URL, stamp: Date = Date())
    case removed
}

/// What Edit profile keeps on this phone, as the API has no place for it: the profile photo (Pond's
/// server takes no uploads) and whether the user's own page shows their stall. Kept per user, in
/// UserDefaults with Android's key names and the photo in a file of the App's own.
struct LocalProfile {
    private let defaults = UserDefaults.standard
    private let files = FileManager.default

    func photo(_ userId: String) -> ProfilePhoto {
        let file = photoFile(userId)
        if defaults.bool(forKey: "photo_removed_\(userId)") { return .removed }
        if let modified = (try? files.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date {
            return .local(file, stamp: modified)
        }
        return .server
    }

    /// Keeps [photo] as the user's: a staged file is copied to the user's own, which is then the one shown.
    func savePhoto(_ userId: String, _ photo: ProfilePhoto) {
        let file = photoFile(userId)
        switch photo {
        case .server:
            break
        case .removed:
            try? files.removeItem(at: file)
            defaults.set(true, forKey: "photo_removed_\(userId)")
        case let .local(staged, _):
            if staged != file {
                try? files.removeItem(at: file)
                try? files.copyItem(at: staged, to: file)
            }
            defaults.set(false, forKey: "photo_removed_\(userId)")
        }
    }

    func showStall(_ userId: String) -> Bool {
        defaults.object(forKey: "show_stall_\(userId)") as? Bool ?? true
    }

    func setShowStall(_ userId: String, _ show: Bool) {
        defaults.set(show, forKey: "show_stall_\(userId)")
    }

    /// Where a photo just taken or chosen waits until Save.
    func stagedFile() -> URL {
        files.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("profile_photo_staged.jpg")
    }

    private func photoFile(_ userId: String) -> URL {
        let dir = files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? files.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("profile_photo_\(userId).jpg")
    }
}
