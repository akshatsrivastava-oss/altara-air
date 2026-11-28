export function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

// A read-only projection of one turn. No database connection or credentials are needed.
export function keysForTurn(turn) {
  const keys = [];
  for (const [i, e] of turn.trace.entries()) {
    const v = e.output;
    const suffix = (turn.id || "incomplete") + ":" + (i + 1);
    switch (e.component) {
      case "Intent Router":
        keys.push({
          key: "iris:route:" + v.route,
          type: "HASH",
          value: {
            intent: v.route,
            decision: v.decision,
            classifier: v.classifier,
          },
        });
        break;
      case "Agent Playbooks":
        keys.push({
          key: "iris:playbook:" + v.article.toLowerCase(),
          type: "HASH",
          value: {
            article: v.article,
            version: v.version,
            topic: e.input.topic,
            answer: v.answer,
          },
        });
        break;
      case "Agent Memory":
        keys.push({
          key: "iris:memory:" + (e.input.session || "traveler") + ":" + (i + 1),
          type: "JSON",
          value: { operation: e.operation, ...v },
        });
        break;
      case "Context Gateway":
        keys.push({
          key: "iris:gateway:" + suffix,
          type: "JSON",
          value: { request: e.input, result: v },
        });
        break;
      case "Lens":
        if (v.evidence)
          keys.push({
            key: "iris:trace:" + (turn.id || "incomplete"),
            type: "STREAM",
            value: turn.trace.map((entry, index) => ({
              id: entry.elapsed + "-" + (index + 1),
              component: entry.component,
              operation: entry.operation,
              status: entry.status,
            })),
          });
        break;
      case "Agent Mesh":
        if (v.events)
          keys.push({
            key: "iris:booking:" + e.input.checkout + ":events",
            type: "STREAM",
            value: v.events.map((x) => ({ id: e.elapsed + "-" + x.seq, ...x })),
          });
        break;
    }
    if (e.tokenImpact)
      keys.push({
        key:
          "iris:tokens:" +
          (e.component === "Intent Router" ? "routing:" : "playbook:") +
          suffix,
        type: "HASH",
        value: {
          component: e.component,
          estimated_tokens_saved: e.tokenImpact.saved,
          stage_tokens_used: e.tokenImpact.used ?? "unavailable",
          ...(e.tokenImpact.skipped && {
            estimated_input: e.tokenImpact.estimatedInput,
            estimated_output: e.tokenImpact.estimatedOutput,
          }),
        },
      });
  }
  return keys;
}

function fields(value) {
  const table = el("dl", null, "key-fields");
  for (const [k, v] of Object.entries(value))
    table.append(el("dt", k), el("dd", String(v)));
  return table;
}
export function redisBrowser(turn) {
  const section = el("section", null, "redis-browser");
  section.setAttribute("aria-label", "Redis Insight mock browser");
  const heading = el("header", null, "db-heading");
  heading.append(
    el("strong", "Redis Insight"),
    el("span", "Mock data", "mock-label"),
  );
  section.append(heading, el("p", "Key browser · selected turn", "db-caption"));
  const all = keysForTurn(turn);
  const filter = el("input");
  filter.type = "search";
  filter.placeholder = "Filter keys…";
  filter.setAttribute("aria-label", "Filter Redis keys");
  const list = el("div", null, "key-list");
  list.setAttribute("aria-label", "Keys");
  const detail = el("div", null, "key-detail");
  let selected =
    all.find((k) => k.key.startsWith("iris:playbook:")) ||
    all.find((k) => k.key.startsWith("iris:route:")) ||
    all[0];
  function select(record) {
    selected = record;
    for (const b of list.children)
      b.setAttribute("aria-pressed", String(b.dataset.key === record?.key));
    detail.replaceChildren();
    if (!record) return;
    detail.append(
      el("h3", record.key),
      el(
        "p",
        record.type === "HASH"
          ? "Hash fields"
          : record.type === "STREAM"
            ? "Stream entries"
            : "JSON document",
        "db-caption",
      ),
    );
    if (record.type === "HASH") detail.append(fields(record.value));
    else if (record.type === "STREAM") {
      for (const { id, ...values } of record.value)
        detail.append(el("h4", id), fields(values));
    } else detail.append(el("pre", JSON.stringify(record.value, null, 2)));
  }
  function filterKeys() {
    const term = filter.value.toLowerCase().trim();
    const matches = all.filter((r) =>
      (r.key + " " + r.type).toLowerCase().includes(term),
    );
    list.replaceChildren();
    for (const record of matches) {
      const b = el("button");
      b.type = "button";
      b.dataset.key = record.key;
      b.append(
        el("span", record.type, "key-type " + record.type.toLowerCase()),
        el("span", record.key),
      );
      b.onclick = () => select(record);
      list.append(b);
    }
    select(matches.includes(selected) ? selected : matches[0]);
    if (!matches.length) detail.append(el("p", "No matching keys."));
  }
  filter.oninput = filterKeys;
  section.append(filter, list, detail);
  const docs = el("a", "About Redis Insight ↗");
  docs.href = "https://redis.io/docs/latest/develop/tools/insight/";
  docs.target = "_blank";
  docs.rel = "noopener noreferrer";
  section.append(docs);
  filterKeys();
  return section;
}
