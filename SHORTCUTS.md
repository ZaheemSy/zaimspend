# User shortcuts

The user types these in messages. Read them as commands.

| Shortcut | Meaning |
|---|---|
| `>>>>` | Commit, push to remote, **and** build a release APK (`cd android && ./gradlew assembleRelease -q`, then copy `app/build/outputs/apk/release/app-release.apk` to the name the user gives; if none is given, use the next number of the last name, e.g. Spendox_test_1 → Spendox_test_2). |
| `>>` | Commit and push to remote only. **No APK.** |
| `-??` | Discuss only. Propose, answer, explain; **do not change any code** until the user says to. |
| `[[]]` | Implement what was just discussed. |
