# S3 storage

Keep the files of a NestJS application of the project in an S3 bucket, or a storage that speaks
S3: AWS, Cloudflare R2, Scaleway, Backblaze B2, MinIO.

Added to an application, it brings:

- an answer to the `files` service: choose S3 storage for it in the settings of the project, and
  what other extensions and your code keep with `files.save`, `read`, `link` and `remove` goes to
  your bucket. Each extension writes in a folder of its own;
- four nodes for the workflows, in the group « Extensions · storage » of the visual editor: **Save
  a file** (a text), **Read a file**, **Link to a file** and **Delete a file**. They see the whole
  bucket, the folders of the extensions included.

The bucket is not made by the extension: create it first, private.

## Settings

Each is a variable of the application, set in each environment. Nothing is kept in the repository.

| Variable               | What it is                                                      |
| ---------------------- | --------------------------------------------------------------- |
| `S3_BUCKET`            | The bucket                                                      |
| `S3_REGION`            | Its region: `us-east-1` by default, `auto` for Cloudflare R2    |
| `S3_ENDPOINT`          | The address of the service, `https://…`; leave it empty for AWS |
| `S3_ACCESS_KEY_ID`     | The access key                                                  |
| `S3_SECRET_ACCESS_KEY` | Its secret                                                      |

Give the key only what it needs on that bucket: reading, writing and deleting its objects (and
listing it, or a missing file reads as refused on AWS).

A link is built from the address of the service: when the application reaches the storage by a
private name (`http://minio:9000`), a browser cannot open its links.

A file is held in memory while it is saved or read: the extension is made for documents and
pictures, not for files of hundreds of megabytes. A refused request is an error with the code of
the storage (`403 AccessDenied`, for example).
