# Configure Google Drive with a repository variable

Each reader may enable Drive-enabled Mode by adding `VITE_GOOGLE_CLIENT_ID` as a GitHub Actions repository variable in their fork. The deployment workflow will pass the value to Vite at build time, while an absent variable will produce a working Local-only Mode; tracked configuration files were rejected because reader-specific commits would make upstream fork synchronization harder.
