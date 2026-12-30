# Third-Party Notices

This project incorporates algorithms and UI interaction patterns selectively adapted from the following open-source software:

## ai-video-editor (Timeline Studio)
- **Repository**: https://github.com/MartinDelophy/ai-video-editor
- **Commit**: `1a42b5bf47fd5f78710979ed03891a3d2d218e38`
- **Adapted Files (translated to TypeScript & adapted to CUTCRAFT AI models)**:
  - `src/lib/timelineSnap.js` → `apps/web/src/lib/timelineSnap.ts`
  - `src/lib/timelineEdgeAutoScroll.js` → `apps/web/src/lib/timelineEdgeAutoScroll.ts`
  - `src/lib/workspaceLayout.js` → `apps/web/src/lib/workspaceLayout.ts`
  - `src/components/WorkspaceDividers.jsx` (accessibility & keyboard resize patterns) → `apps/web/src/components/ui/StudioPrimitives.tsx`
- **No third-party media assets, fonts, logos, or model weights were copied.**

```text
MIT License

Copyright (c) 2026 MartinDelophy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
