# Dev journal

One markdown file per day of real work (`YYYY-MM-DD.md`), written from the
commit history — this is the repo's "second brain": what shipped, why,
and what was decided that isn't captured anywhere more formal.

Wikilinks (`[[FR-10]]`, `[[0002-typescript-monorepo-2d-to-3d]]`) are
encouraged and checked for dead links by `scripts/check-docs-graph.mjs`
(part of the `governance` workflow) — link a journal entry to the ADR or
requirement it touches rather than re-explaining it.

Entries can be generated/updated from git history with the `git-day-blog`
skill once there's history worth summarizing.

## Every fix and build

Since 2027-01-02, every fix or build must document how and why it was
solved, in the same PR (`AGENTS.md`). Write in plain English and cover:

- the symptom or the goal;
- the root cause, for a fix;
- the change and why this approach was chosen;
- the tests that guard it and the commands to rerun them;
- problems hit along the way and how they were fixed.

Add a diagram or another visual whenever possible: a Mermaid flow or
sequence, a timeline, before/after screenshots, or a timing chart. Diagrams
cite formal IDs such as FR-48 or CF-014. Mermaid renders on GitHub and on
the knowledge site. The formal spec wins if a diagram and the spec differ.

Put journal images in `apps/knowledge/media/journal/` and reference them
from `docs/journal/` on a line of their own, as
`![description](../../apps/knowledge/media/journal/<file>)`. GitHub reads
that path directly, and the knowledge build rewrites it for the site.
Reuse existing files where possible and compress screenshots to keep the
repository small. Generate charts with a small committed script when they
are based on data, and check that the visuals render before opening the PR.

For a full example, see [2027-01-02](2027-01-02.md).
