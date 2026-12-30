# Logging by voice

Say "log a 90 mL bottle" or "log a wet diaper" to a speaker, hear back what was saved, say "undo that" if it is wrong.

Bramble has no microphone in this. It gives an assistant four tools over MCP (the Model Context Protocol): log a bottle, log a
diaper, undo the last one, and say when the last feed and diaper were. An AI turns the sentence into one of these.

## With an Echo and Home Assistant

An old Echo can become a voice satellite of Home Assistant with [echo-dot-assist](https://github.com/Gamer92000/echo-dot-assist).
Its README lists the models that work; unlocking one can break it for good. Bramble needs nothing on the Echo itself.

1. In Home Assistant add an AI conversation agent (Anthropic, Google Gemini, OpenAI or Ollama) and pick it in the Assist pipeline the Echo uses.
   The built-in agent without an AI cannot use these tools.
2. In Bramble: Settings › Integrations › Voice › **Switch on**, then **Copy address**.
3. In Home Assistant: Settings › Devices & services › Add integration › **Model Context Protocol Client**. Paste the address. Home Assistant
   must reach it: open your Bramble's address from there first if you are unsure. At home the server's own address works too:
   `http://<your server>/bramble/assistant/<the same key>`.
4. On the same page open your AI agent, tap its cogwheel and tick **Bramble** under AI tools.
5. Before the Echo is ready, try it by typing in Home Assistant's own Assist: "log a wet diaper", then "undo that".

Another assistant that speaks MCP over HTTP ("Streamable HTTP") takes the same address, with no token.

## What it does with a sentence

- Milk: one batch or one premade bottle ready is what a bottle comes from. With more than one, it asks which. Formula comes only from formula made ahead, never from breast milk.
- "Log bottle two" takes that premade bottle whole; "she drank 50 of it" records 50.
- An amount under half or over twice the usual bottle ("fifteen" for "fifty") is asked about, and so is a bottle within 15 minutes of another.
- The timeline says **Voice**, because a speaker does not know who was talking.
- Medicine, weight and temperature are not there: a misheard dose must not look like a record.

## Who can use it

The address holds the key. Whoever has it can log bottles and diapers, take the last one back, and hear the latest feed and diaper; nothing else. Switch off
and on in Bramble for a new one. The key and the sign-in it uses are in `data/voice.json` on the server (readable by its owner only), and nginx
does not log the address. What you say goes to the AI your assistant uses, and Bramble's answers with it.
