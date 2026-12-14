# GetPronto SDK

A JavaScript/TypeScript SDK for the GetPronto API. This SDK allows you to manage files and images on the GetPronto platform.

Full documentation can be found in [our docs area](https://www.getpronto.io/docs).

## Installation

```bash
npm install getpronto-sdk
```

## Usage

### Initializing the Client

```javascript
import GetProntoClient from "getpronto-sdk";

const client = new GetProntoClient({
  apiKey: "YOUR_API_KEY",
  baseUrl: "https://api.getpronto.io/v1", // Optional, defaults to this
  timeout: 10000, // Optional, per-attempt timeout in ms. Off by default
  retries: 2, // Optional, extra attempts after a failure. Defaults to 0
});
```

`timeout` and `retries` apply to API requests, not to the direct upload of the file bytes to storage, so a large upload isn't cut off by a short timeout.

With `retries` set, the SDK retries with exponential backoff:

- **Rate limits (429):** retried for any request, honouring `Retry-After` up to 30 seconds.
- **Network errors, timeouts and 5xx:** retried for `GET` requests only, because a failed `POST` (such as confirming an upload) may already have taken effect.
- **Quota errors (`quota_exceeded`) and other 4xx:** never retried.

A timed-out request throws an `APIError` with `status: 0` and `statusText: "Timeout"`.

### File Operations

#### Uploading Files

The SDK supports multiple file input types:

**1. Using a local file path**

```javascript
const result = await client.files.upload("./path/to/file.jpg");
```

**2. Using a remote URL**

```javascript
const result = await client.files.upload("https://example.com/image.jpg");
```

**3. Using a Buffer**

```javascript
const buffer = Buffer.from("Hello World");
const result = await client.files.upload(buffer, {
  filename: "hello.txt",
  mimeType: "text/plain"
});
```

**4. Using a Data URL**

```javascript
const dataUrl = "data:text/plain;base64,SGVsbG8gV29ybGQ=";
const result = await client.files.upload(dataUrl);
```

**5. Using a File object**

```javascript
const file = new File(["hello"], "hello.txt");
const result = await client.files.upload(file);
```


#### Custom Filename and MIME Type

You can specify a custom filename and MIME type with any upload method:

```javascript
const result = await client.files.upload(file, {
  filename: "custom-name.jpg",
  mimeType: "image/jpeg"
});
```

#### List Files

```javascript
const files = await client.files.list();

// With pagination
const page2 = await client.files.list({
  page: 2,
  pageSize: 10
});

// Search, filter and sort
const logos = await client.files.list({
  search: "logo", // matches the filename
  type: "image", // "image" | "video" | "json" | "file"
  folder: "brand", // folder name
  sortBy: "size", // "name" | "size" | "date" (default)
  sortOrder: "asc", // "asc" | "desc" (default)
});

// Every file, without handling pages yourself (fetched 100 at a time)
for await (const file of client.files.iterate({ folder: "brand" })) {
  console.log(file.name);
}
```

`iterate()` takes the same filters as `list()`. If you delete or upload files while
looping, later pages shift, so collect the ids first when you're changing what you list.

#### Get File Details

```javascript
const fileDetails = await client.files.get("file-id");
```

#### Rename a File

```javascript
// Only the name changes. The URL stays the same, so existing links keep working.
const { data: file } = await client.files.rename("file-id", "Team photo.jpg");
```

#### Replace a File (Pro)

```javascript
// New image, same URL: existing links and embeds show the new one.
// JPEG/PNG/WebP/AVIF are converted to the original's type; GIF, SVG and HEIC need the same type.
const { data: file } = await client.files.replace("file-id", newImageBuffer, { filename: "hero.png" });
```

#### Delete a File

```javascript
await client.files.delete("file-id");
```

#### Folders

Folder methods and `files.move()` need a secret key.

```javascript
// List folders (alphabetical), with file counts
const { data } = await client.folders.list();
// { folders: [{ id, name, fileCount, createdAt }], unfiledCount, totalCount }

const { data: folder } = await client.folders.create("avatars"); // 409 if the name exists
await client.folders.rename(folder.id, "profile-pictures");
await client.folders.delete(folder.id); // keeps the files; they become unfiled

// Upload straight into a folder by name
await client.files.upload(file, { folder: "avatars" });
```

#### Move Files Between Folders

```javascript
// One file or many, by folder id
await client.files.move(["file-id-1", "file-id-2"], folder.id);

// Move out of all folders
await client.files.move("file-id-1", null);
```

#### Get Allowed File Types

```javascript
// Get all allowed MIME types
const mimeTypes = client.files.getAllowedMimeTypes();

// Get all allowed file extensions
const extensions = client.files.getAllowedExtensions();

// Check if a specific MIME type is allowed
const isAllowed = client.files.isAllowedMimeType("image/jpeg");
```

### Image Transformations

The SDK provides a fluent interface for transforming images. You can chain multiple transformations together and then either get a URL for the transformed image or download the transformed image directly.

#### Get a Transformed Image URL

```javascript
// Generate a URL for the transformed image
const imageUrl = await client.images
  .transform("image-id")
  .resize(800, 600)
  .grayscale()
  .quality(90)
  .toURL();

```

#### Available Transformations

The SDK supports the following image transformations:

**Resize**
```javascript
// Resize to specific dimensions (width, height, fit)
// Fit options: "cover", "contain", "fill", "inside", "outside"
.resize(800, 600, "cover")

// Resize to width only
.resize(800)

// Resize to height only
.resize(undefined, 600)
```

**Quality**
```javascript
// Set quality (1-100)
.quality(90)
```

**Blur**
```javascript
// Apply Gaussian blur (0.3-1000)
.blur(5)
```

**Sharpening**
```javascript
// Apply image sharpening
.sharpen()
```

**Grayscale**
```javascript
// Convert to grayscale
.grayscale()
```

**Rotation**
```javascript
// Rotate image by degrees (-360 to 360)
.rotate(90)
```

**Border**
```javascript
// Add a border (width in pixels, color in hex)
.border(5, "FF0000")  // 5px red border
```

**Crop**
```javascript
// Crop image (x, y, width, height)
.crop(100, 100, 500, 500)
```

**Format Conversion**
```javascript
// Convert to a specific format
.format("webp")  // "jpeg", "png", "webp", "avif", "gif", "tiff"

// Or let Get Pronto choose an efficient, widely-supported format
.format("auto")
.quality("auto")  // picks a compression level per image
```

#### Responsive Images

`imageProps` builds `<img>` attributes with a `srcset`, so the browser downloads the
size it needs. It runs locally, needs no API key, and makes no network call.

```jsx
import { imageProps } from "getpronto-sdk";

const props = imageProps(file, {
  widths: [400, 800, 1200],
  sizes: "(max-width: 768px) 100vw, 50vw",
  format: "auto",
  q: "auto",
});

<img {...props} alt="Product photo" />
```

Pass a file object rather than a URL string and you also get `width` and `height`,
which stop the page shifting as images load. Candidate widths larger than the
original are dropped. Each width is a separate transform, so keep the list short.

#### Next.js `<Image>`

`getprontoLoader` makes Next.js request each image size from Get Pronto, with
automatic format and quality. Like `imageProps`, it needs no API key and makes no
network call. To use it for every `<Image>`, add a loader file:

```js
// image-loader.js
"use client";
export { getprontoLoader as default } from "getpronto-sdk";
```

```js
// next.config.js
module.exports = {
  images: { loaderFile: "./image-loader.js" },
};
```

Then pass a Get Pronto URL as `src`:

```jsx
import Image from "next/image";

<Image src={file.secureUrl} width={800} height={600} alt="Product photo" />
```

Relative paths such as `/logo.png` are left alone, so images in `public/` still work.
To use it on one image only, pass `loader={getprontoLoader}` instead of setting
`loaderFile`. Each width Next.js requests is a separate transform against your quota,
so for responsive images consider trimming `images.deviceSizes` in `next.config.js`.

#### Example: Multiple Transformations

```javascript
// Chain multiple transformations
const imageUrl = await client.images
  .transform("image-id")
  .resize(800, 600)
  .quality(90)
  .grayscale()
  .blur(2)
  .format("webp")
  .toURL();
```

#### Custom Domains (Pro and Max)

Connect your own domain, such as `images.yourbrand.com`, in the dashboard under
Settings. No code changes are needed: `secureUrl`, `toURL()`, `imageProps()` and
`getprontoLoader` then use your domain, and your existing `api.getpronto.io` URLs keep
working. See the [custom domains guide](https://www.getpronto.io/docs/custom-domains).

#### Advanced: Get the Transformed Image as a Blob

In some cases, you might need the actual image data rather than just a URL. For these scenarios, use the `transform()` method:

```javascript
// Get the transformed image as a Blob
const imageBlob = await client.images
  .transform("image-id")
  .resize(800, 600)
  .grayscale()
  .transform();

// Example: Create an object URL from the blob
const objectUrl = URL.createObjectURL(imageBlob);

```

## Use with AI Agents

Get Pronto works natively with AI agents like Claude Code and Cursor via the [getpronto-mcp](https://www.npmjs.com/package/getpronto-mcp) server. Agents can upload, transform, and manage images using MCP tools.

Add to your Claude Code MCP config (`.mcp.json`):

```json
{
  "mcpServers": {
    "getpronto": {
      "command": "npx",
      "args": ["-y", "getpronto-mcp"],
      "env": {
        "GETPRONTO_API_KEY": "pronto_sk_..."
      }
    }
  }
}
```

Or omit the API key — the agent can generate a free ephemeral test key on demand (100MB storage, 7-day TTL, no signup required).

See the [getpronto-mcp README](https://github.com/getpronto-io/getpronto-mcp) for full details.

## Error Handling

The SDK uses custom error classes for better error handling:

```javascript
try {
  const result = await client.files.upload(file);
  console.log("Upload successful:", result);
} catch (error) {
  if (error.name === "APIError") {
    console.error(`API Error (${error.status}): ${error.message}`);
  } else {
    console.error("Upload error:", error);
  }
}
```

## Publishing

```bash
npm login --registry https://registry.npmjs.org
npm publish --registry https://registry.npmjs.org/
```

## License

MIT