# Technical setup of the Microsoft sign-in

Only needed if you **host Federlicht yourself** or want to use **your own app registration**, for example in a company.
If you simply want to write with Federlicht, you don’t need this: [Connect Federlicht to OneDrive](https://silentducktoy78.github.io/federlicht/en/guide.html).

## 1. Register the app

1. Open <https://entra.microsoft.com> and sign in with your Microsoft account.
   - With a personal account (e.g. Microsoft 365 Family), Microsoft requires a free directory of your own.
     If you are told that there is no directory, create a free Azure account at <https://azure.microsoft.com/free>.
     Microsoft may ask for a credit card to verify your identity; the app registration itself costs nothing.
2. On the left: **Applications → App registrations → New registration**.
3. Fill in:
   - **Name:** `Federlicht`
   - **Supported account types:** *Accounts in any organizational directory and personal Microsoft accounts*
     (this lets personal accounts **and** work or school accounts sign in).
   - **Redirect URI:** platform **Single-page application (SPA)**, address
     `https://<your-address>/auth-redirect.html`, i.e. the address of your copy of Federlicht
     (for the hosted copy `https://silentducktoy78.github.io/federlicht/auth-redirect.html`)
4. Click **Register**.
5. Copy the **Application (client) ID** from the overview page.

You do not need to add permissions. When you first sign in, Microsoft asks whether Federlicht may access your files
(read and write files you have access to, so that shared folders work as well).

## 2. Enter the client ID

- **Your own copy, for everyone:** enter it at `msClientId` in the file `config.js`. If the value is empty, Federlicht asks for it the first time someone opens a OneDrive folder.
- **The hosted copy, only in this browser:** enter it in Federlicht under *Options → Microsoft account → Advanced*. If the field is empty, the built-in ID is used.

The client ID is not a secret: the browser sends it to Microsoft at every sign-in, and it gives nobody access to files.
Federlicht does not need a *client secret*. Do not create one, and never put one in the repository.

## Good to know

- Without publisher verification, Microsoft shows “unverified” on the consent screen. For work and school accounts, IT then usually has to approve
  ([publisher verification](https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview)).
- The app requests `User.Read` and `Files.ReadWrite.All` (delegated). `Files.ReadWrite` would not cover shared folders.
- In OneDrive, Federlicht checks for outside changes every 15 seconds and loads them; in a local folder, every 3 seconds.
