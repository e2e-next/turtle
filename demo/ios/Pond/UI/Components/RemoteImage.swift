import SwiftUI
import UIKit

/// A photo from the server's /images, through the App's one URLSession (so through tunnel, with
/// Pond's headers), cropped to fill its frame, [placeholder] until it has loaded. Decoration unless it
/// has a [contentDescription]. UIImage decodes the server's webp.
struct RemoteImage: View {
    let path: String?
    var contentDescription: String? = nil
    var placeholder: Color = PondColors.imagePlaceholder

    @State private var image: UIImage?

    var body: some View {
        placeholder
            .overlay {
                if let image {
                    FillImage(image: image)
                }
            }
            .clipped()
            .accessibilityElement()
            .accessibilityLabel(contentDescription ?? "")
            .accessibilityAddTraits(.isImage)
            .accessibilityHidden(contentDescription == nil)
            .task(id: path) {
                guard let path else {
                    image = nil
                    return
                }
                image = await ImageLoader.shared.image(Http.imageURL(path))
            }
    }
}

/// Loads and keeps the App's images: an in-memory cache, and one request per URL however many views
/// ask for it at once.
actor ImageLoader {
    static let shared = ImageLoader()

    private let cache = NSCache<NSURL, UIImage>()
    private var loading: [URL: Task<UIImage?, Never>] = [:]

    /// The image at [url], or nil when it could not be read.
    func image(_ url: URL) async -> UIImage? {
        if let cached = cache.object(forKey: url as NSURL) { return cached }
        if let task = loading[url] { return await task.value }
        let task = Task<UIImage?, Never> {
            var request = URLRequest(url: url)
            PondHeaders.apply(to: &request)
            guard let (data, response) = try? await Http.session.data(for: request),
                  let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode)
            else { return nil }
            return UIImage(data: data)?.preparingForDisplay()
        }
        loading[url] = task
        let image = await task.value
        loading[url] = nil
        if let image { cache.setObject(image, forKey: url as NSURL) }
        return image
    }
}

/// The photo cropped to fill exactly the frame it is given. SwiftUI's scaledToFill would draw a view
/// larger than the frame, clipped, and the accessibility frame of a container around it would take
/// the larger size: a UIImageView keeps both to the frame.
private struct FillImage: UIViewRepresentable {
    let image: UIImage

    func makeUIView(context: Context) -> UIImageView {
        let view = UIImageView()
        view.contentMode = .scaleAspectFill
        view.clipsToBounds = true
        view.isAccessibilityElement = false
        return view
    }

    func updateUIView(_ view: UIImageView, context: Context) {
        view.image = image
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIImageView, context: Context) -> CGSize? {
        proposal.replacingUnspecifiedDimensions()
    }
}
