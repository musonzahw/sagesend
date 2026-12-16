<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/c41dfd6a-270e-43ca-9774-f1b10ef46ffe

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Windows desktop app (Electron)

The desktop build packages the React frontend and local Node transfer service with Electron.
It requires Node.js and an Electron Windows x64 ZIP in your Downloads folder.

1. Build the app:
   `npm run desktop:build`
2. Launch `desktop-output/SageSend-win32-x64/SageSend.exe`.
