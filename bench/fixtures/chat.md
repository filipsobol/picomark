# Chat: add a read-only preview

**User:** Can we preview a config change before applying it? Show me what the output would look like. Don't change the files yet.

**Assistant:** I’d keep preview and apply on the same code path, up to the point where we write the file. The preview can display a diff:

```diff
--- a/settings.toml
+++ b/settings.toml
@@ -1,2 +1,2 @@
 [build]
-jobs = 2
+jobs = 4
```

| Command | Prints diff | Writes file |
| :--- | :---: | :---: |
| `config apply --dry-run` | yes | no |
| `config apply` | no | yes |

> A preview is a snapshot, not a promise that the file is unchanged later.

**User:** Good. What happens if there’s nothing to change, or the file is missing?

**Assistant:** I'd treat them differently:

1. Already up to date: print `No changes` and exit successfully.
2. File missing: explain which path was tried and exit nonzero. Don't create it implicitly.

- [x] Keep the preview side-effect free.
- [ ] Decide whether the real command should print the diff, too.

~~Create a default file when missing.~~ That would hide mistakes in the input path.

**User:** Leave the diff out for now. Give me an example call.

**Assistant:** Sure:

```sh
config apply --dry-run --set build.jobs=4
```

If the diff looks right, rerun it without `--dry-run`. For a relative path like `./settings.toml`, both commands resolve it from the current directory.
