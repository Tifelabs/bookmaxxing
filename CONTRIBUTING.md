# Contributing to Bookmaxxing

Thank you for your interest in contributing to Bookmaxxing.

Bookmaxxing is a curated collection, not a directory of everything on the internet. Every submission should offer genuine educational, intellectual, historical, or cultural value.

## What can you contribute?

You can suggest:

- Books and literature.
- Research papers and academic publications.
- Articles, essays, and blog posts.
- Lectures, courses, and educational videos.
- Documentaries and podcasts.
- Archives, historical documents, and useful websites.

## Contribution guidelines

Before submitting a resource:

1. Make sure it offers meaningful value.
2. Verify that the URL works and leads to the intended resource.
3. Prefer original sources and authoritative publications.
4. Avoid duplicates, advertisements, affiliate links, and low-quality content.
5. Write an original, concise explanation of why the resource deserves inclusion.

Free and openly accessible resources are encouraged, but valuable resources behind legitimate paywalls may also be considered.

## Entry format

Resources are stored in JSON files under `data/`, organized by subject.

Each entry follows this structure:

```json
{
  "section": "books",
  "type": "book",
  "title": "The Code Book",
  "creator": "Simon Singh",
  "year": 1999,
  "url": "https://en.wikipedia.org/wiki/The_Code_Book",
  "why": "The history of secret writing, from Caesar to quantum."
}
```

### Field reference

| Field | Required | Description |
|---|---|---|
| `section` | Yes | Collection section |
| `type` | Yes | Resource type |
| `title` | Yes | Resource title |
| `creator` | No | Author or creator |
| `year` | No | Publication or creation year |
| `url` | Yes | Resource URL |
| `why` | Yes | Why the resource deserves inclusion |

Use the existing values defined in the project's data and validation rules for `section` and `type`. Do not invent new categories without discussing them first.

## Submitting a contribution

1. Fork the repository.
2. Edit the appropriate JSON file inside `data/`.
3. Add your resource using the established entry format.
4. Run the project validation command:

   ```bash
   node src/build.js
   ```

5. Submit a pull request explaining what you added and why.

Please keep pull requests focused. One resource per pull request is preferred because it makes review easier.

## Review process

Every submission is reviewed before being accepted.

We may edit, decline, or request changes to a submission to maintain the quality and consistency of the collection.

Submitting a resource does not guarantee inclusion.

## A final note

Contribute things worth discovering, learning from, and preserving.

Thank you for helping make knowledge more accessible.

**Explore. Learn. Preserve.**