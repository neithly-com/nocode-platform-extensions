# SMTP

Send e-mails from a NestJS application of the project through your own SMTP server: the one of
your host, of a mail provider, or one you run.

Added to an application, it brings:

- an answer to the `email` service: choose SMTP for it in the settings of the project, and what
  other extensions and your code send with `email.send` goes through your server;
- a node for the workflows, **Send an e-mail** (to, subject, message), in the group « Extensions ·
  email » of the visual editor.

## Settings

Each is a variable of the application, set in each environment. Nothing is kept in the repository.

| Variable        | What it is                                                             |
| --------------- | ---------------------------------------------------------------------- |
| `SMTP_HOST`     | The server, `smtp.example.com`                                         |
| `SMTP_PORT`     | Its port: 587 by default                                               |
| `SMTP_SECURITY` | `starttls` (default, port 587), `tls` (port 465) or `none`             |
| `SMTP_USER`     | The user to sign in as; leave it empty for a server that asks for none |
| `SMTP_PASSWORD` | The password of that user                                              |
| `SMTP_FROM`     | The sender, `shop@example.com` or `Shop <shop@example.com>`            |

With `starttls`, a server that offers no encryption is refused. Use `none` only for a server on the
same machine or private network: the password and the e-mails then travel in clear.

A send that fails is an error for whoever asked, with the code of the server (`EAUTH 535`, for
example) and nothing of the message. It is not retried: a workflow step says how many attempts it
takes.
