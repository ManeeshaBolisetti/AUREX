# Phase 3 manual checklist: computer website and mobile app

**What we built:**
- **Computer website** (`computer/`): a React page, built with Vite, that shows "Connected" when the backend and database work. The backend serves it, so the shop PC runs one program.
- **Mobile app** (`mobile/`): an Expo app with Home (connection status) and Settings (type the shop computer's address). It stores no shop records.

Open Windows PowerShell. Paths are inside `C:\Users\Maneesha\Desktop\Learnings\shopify`.

> **Updated in Phase 5:** the website and the phone app now ask you to sign in first (see the [Phase 5 checklist](./phase-5.md)). The steps below were written for Phase 3, so they only work as written before you create an account; use them as a guide to the connection checks. The phone's shop address is now set on its sign-in screen.

## Part A: computer website

1. **Do:** Install and build the website (first time only for `install`):
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\computer
   npm.cmd install
   npm.cmd run build
   ```
   **Expect:** `built in ...` and a new `computer\dist` folder.
   **If it fails:** Check `node --version` works and you are connected to the internet for `install`.

2. **Do:** Start the backend (if it is not already running):
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend
   npm.cmd start
   ```
   **Expect:** `Backend running on http://localhost:3000`.
   **If it fails:** If it says the port is in use, the backend is already running; carry on.

3. **Do:** In your browser open `http://localhost:3000`.
   **Expect:** The AUREX Dashboard with a green **Connected** badge and `SQLite`, a version number, and `Foreign keys: On`. Only Dashboard is clickable; the other menu items are greyed out (they come in later phases).
   **If it fails:** If you see `{"error":"Not found"}`, step 1 was not done; run `npm.cmd run build` and refresh.

4. **Break it on purpose. Do:** In the backend window press `Ctrl+C`, then click **Check again** on the website.
   **Expect:** A red **Not connected** badge and "Cannot reach the backend. Check that it is running."
   **If it fails:** If it still says Connected, another backend copy is running; close other PowerShell windows running `npm.cmd start`.

5. **Do:** Start the backend again (step 2) and click **Check again**.
   **Expect:** It turns **Connected** again without reloading the page.
   **If it fails:** Refresh the browser page.

## Part B: mobile app (Android emulator on this PC)

The emulator is the most reliable test because it does not depend on Wi-Fi or the firewall.

6. **Do:** Start the Android emulator from Android Studio (Device Manager), then in PowerShell:
   ```powershell
   cd C:\Users\Maneesha\Desktop\Learnings\shopify\mobile
   npm.cmd install
   npx.cmd expo start --android
   ```
   **Expect:** After a minute the AUREX Shop Manager app opens in the emulator with Home and Settings tabs. First, it says "Not set up" with a button to open Settings.
   **If it fails:** If the emulator shows its home screen only, run the command again, or press `a` in the PowerShell window.

7. **Break it on purpose. Do:** Open **Settings** and tap **Save and test** with the box empty.
   **Expect:** A red message "Enter the shop computer address, for example 192.168.1.20:3000."
   **If it fails:** Tell me what text you see.

8. **Do:** In the box type `10.0.2.2:3000` (the emulator's name for this PC), tap **Save and test**. If Android asks about nearby devices, tap **Allow**.
   **Expect:** A green **Connected** card: "Saved. The shop computer and its database are working." The Home tab also shows **Connected**.
   **If it fails:** Check the backend is running (Part A step 2). If Android blocked access, the app shows **Allow access** and **Open phone settings** buttons; allow it and tap **Check again**.

9. **Break it on purpose. Do:** On Home, stop the backend (`Ctrl+C`) and tap **Check again**.
   **Expect:** **Not connected**: "Cannot reach the shop computer. Check the address, that the backend is running, and the Wi-Fi."
   **If it fails:** Wait a few seconds; a wrong address can take 5 seconds to time out.

10. **Do:** Close the app in the emulator, reopen it, and look at Settings.
    **Expect:** The address you saved is still there.
    **If it fails:** Tell me; saving the address may have failed.

## Part C: your real phone (Wi-Fi)

11. **Do:** On your PC find its Wi-Fi address:
    ```powershell
    (Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias Wi-Fi).IPAddress
    ```
    **Expect:** An address such as `192.183.5.98`. It can change, so check each time.
    **If it fails:** Run `ipconfig` and look for "IPv4 Address" under the Wi-Fi section.

12. **Do:** Make sure the phone is on the same Wi-Fi, run `npx.cmd expo start` in `mobile`, and scan the QR code with Expo Go.
    **Expect:** The AUREX app opens on your phone.
    **If it fails:** Windows Firewall may block the phone from reaching the PC, and without administrator access you cannot allow it. The emulator test above still proves the app works. Tell me what you see and we will find another way.

13. **Do:** In Settings on the phone type `<your PC address>:3000` and tap **Save and test**.
    **Expect:** **Connected**. (Phones with Android 17 may ask once to allow access to nearby devices; tap Allow.)
    **If it fails:** Same cause as step 12 (firewall) or the address changed; repeat step 11.

## Automated tests (optional)

```powershell
cd C:\Users\Maneesha\Desktop\Learnings\shopify\backend ; npm.cmd test
cd C:\Users\Maneesha\Desktop\Learnings\shopify\computer ; npm.cmd test
cd C:\Users\Maneesha\Desktop\Learnings\shopify\mobile ; npm.cmd test
```
**Expect:** backend `pass 8`, computer `7 passed`, mobile `19 passed`.

**Phase works if:** the browser dashboard shows Connected and turns to Not connected when the backend is stopped, the mobile app shows Connected after you save a working address, and the saved address is still there after reopening the app. Reaching the backend from a real phone also needs the firewall to allow it; if you cannot test that, say so and we will decide how to continue.

**Reminder:** commit with Git once you confirm this phase works.
