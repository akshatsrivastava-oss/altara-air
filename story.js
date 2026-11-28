export const story = [
  [
    "Find Maya’s outbound flight",
    "Find flights from JFK to SFO next Friday for one adult.",
    "Open Context Gateway and match the flight numbers and prices to the search results.",
  ],
  [
    "Change one constraint",
    "Only show nonstop flights.",
    "Open Agent Memory. The date and airports survive the follow-up. The connecting fare disappears.",
  ],
  [
    "Try a blocked route",
    "Can you recommend a restaurant in San Francisco?",
    "Inspect this turn and open Intent Router. The scope rule used zero LLM tokens. Compare the estimated tokens saved with a model classification, then open Redis Insight to see the blocked route.",
  ],
  [
    "Look at the trade-off",
    "Include connections again.",
    "Open Context Gateway. AT 416 returns to the list.",
  ],
  [
    "Compare the options",
    "Compare these fares. What do I trade for the lowest price?",
    "Compare the one-stop AT 416 with a nonstop. Open Lens and inspect the fare evidence.",
  ],
  [
    "Ask about baggage",
    "What can I bring as a carry-on on Altara?",
    "Inspect Agent Playbooks to see the estimated answer-generation tokens saved. Open Redis Insight and select ALT-BAG-01 to read the exact policy. Intent Router shows any tokens used to classify this question.",
  ],
  [
    "Review the new price",
    "Review AT 416.",
    "Open Context Gateway. The one-adult sample fare moves from $218 to $248 at review.",
  ],
  [
    "Accept and book",
    "Confirm the demo booking.",
    "Open Agent Mesh. Replay with interruption, then reconnect. The confirmation stays the same.",
  ],
  [
    "Save a durable detail",
    "Remember that I prefer a window seat for future trips.",
    "Open Agent Memory and point to the saved traveler preference.",
  ],
  [
    "Come back for another trip",
    "What do you remember about me?",
    "Sending this step begins a fresh visit. Agent Memory shows the saved window seat and an empty current itinerary.",
  ],
  [
    "Retrieve Maya’s booking",
    "Show my trips.",
    "Inspect Context Gateway to match the saved trip to Maya’s earlier confirmation.",
  ],
];
export const returnStep = story.findIndex(
  ([name]) => name === "Come back for another trip",
);
