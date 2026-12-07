# Demo script

`npm start` ends the world when the app is quit, and the next start is a new world. Step 5 quits the app, so start the two apart, each in its own terminal, and open <http://127.0.0.1:4810/panel> beside the app:

```sh
npm run -s start -w @app/simulator
npm run -s start -w @app/desktop
```

## Before the call

- Run `npm run eval:agent -- challenge` three times. Each time, the offer must be read as $451.00 (`challenge-offer` passes).
- Run `npm run prepare-points`, so that resetting to a starting point goes straight to the timeline. It takes a while.
- Record the whole demo once, as a backup.

## The demo

1. **First read.** Start from a new world, with an empty `.data/app`. The first read has a screen of its own for about half a minute: three counts that go up, and under the opening sentence what the app does and what it never does. It closes on "Read N emails. Found N commitments. N need you, N are new." The timeline opens on what happened. The new bills are one line under it: "Keep them quiet" or "Look through them".
2. **The renewal arrives.** In the panel, reset to "Renewal arrives" and press Next event.
3. **Found.** The window opens on what needs you. Tallowwood is up 20.0%, from $412.60 to $495.10, with both sources on the card. Switch to Everything and back to Needs you.
4. **Asked.** Click Challenge it for the letter.
   - The first letter asks for your full name, because companies ask who is writing. Type "Robin Ellery".
   - Under the buttons: only this letter leaves your computer, to service@tallowwood.example.
   - Approve and send (`⌘↵`). The card stays on Tallowwood and says what is next: "I'll bring this back when they answer, or on Fri 13 Mar if they haven't."
   - Press `↓` to move on. Tallowwood leaves Needs you.
5. **Remembered.** Quit the app and start it again with the second command. It is still waiting. Open Tallowwood from the card header (or press `→`): the case ends with the same Next step.
6. **Answered.** In the panel, under Replies waiting, pick "offer $451.00". Skip a week.
7. **Outcome.** The row needs you. The card says "$44.10 less", down to $451.00 from $495.10, with their sentence as the source. Open Tallowwood from the card header (or press `→`) for the case so far.
8. **Accepted.** Click Accept $451.00. The row is quiet, and the card moves on. Click Tallowwood and open it from the card header (or press `→`): the case's Next step says "$451.00 should be charged on Fri 27 Mar."
9. **A document.** In the panel, add a document: a PDF from `seed/pdf`. It lands in the watched documents folder, `.data/documents`, and is read like mail.
10. **The model goes away.** In the panel, break the model ("model down"). The status line says the model isn't answering. Add an email: it waits, and the status line counts it. Turn the model back on, and it catches up.

## Other endings

- **Refused.** Again from step 2, with the default answer. The card says "No change: still $495.10", with the refusal in their words, and Reply, Snooze or Cancel. Reply opens a drafted push-back to the same conversation: how long you have paid them, last year's price, and the last day to act.
- **Mail is down.** Again, with "mail down" on at step 4. The letter stays, nothing is sent, the card says so in red and the status line says mail isn't answering. Turn it off and press Send again.
- **Who are you?** Sign as "Robin" at step 4, and Tallowwood asks for your full legal name. Click Reply and answer. A name can be changed in Connections.
