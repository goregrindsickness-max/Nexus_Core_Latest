<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/da827463-4bc7-4b9a-9a08-5cd37249bf36

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## AI Studio change safety

This GitHub repository is the source of truth for the AI Studio app. Before replacing or regenerating application code, preserve these tested invariants and run `npm test`:

- Ownership claims against already-verified bands return HTTP 409; lineup-member claims must be explicitly requested.
- Standard show-list queries omit optional load-in, advancing, and settlement fields so schema differences do not break reads.
- Explicit embargo and draft publication statuses always keep a show private, including when its status is `Active` or it is community-submitted.

Keep the corresponding regression tests in `src/__tests__/bandClaimVerification.test.ts`, `src/__tests__/bandwidthGuardrails.test.ts`, `src/__tests__/showMultiDayAndBandEvents.test.ts`, and `src/__tests__/invariants/community-show-sync.test.ts` when making AI Studio changes.
