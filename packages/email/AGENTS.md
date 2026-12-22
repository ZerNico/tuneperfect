# Email: Agent Guide

Templates for the emails the API sends. This is the one place that uses **React**, because React Email needs it.

```bash
bun run dev                # preview on port 3003
```

To add an email: create the template in `emails/` with `@react-email/components`, add a `render…` function to `index.tsx` that returns HTML and plain text, and call it from the API. Look at `verify-email.tsx` first.
