function shuffle(items) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function drawQuestions(records) {
  const lastSeen = new Map();
  records.forEach((record, index) => record.ids.forEach(id => lastSeen.set(id, index)));
  const groups = new Map(subjects.map(subject => [subject, []]));
  for (const item of shuffle(questionBank)) groups.get(item.category).push(item.id);
  for (const pool of groups.values()) {
    pool.sort((a, b) => (lastSeen.get(a) ?? -1) - (lastSeen.get(b) ?? -1));
  }
  const chosen = [];
  const pools = [...groups.values()];
  const hasUnseen = pool => pool.length > 0 && !lastSeen.has(pool[0]);
  for (const pool of pools.filter(hasUnseen)) chosen.push(pool.shift());
  while (chosen.length < size) {
    const available = shuffle(pools.filter(hasUnseen));
    if (!available.length) {
      const coverage = new Set(chosen.map(id => byId.get(id).category));
      const remaining = pools.flat().sort((a, b) => lastSeen.get(a) - lastSeen.get(b));
      for (const id of remaining) {
        if (chosen.length === size) break;
        const subject = byId.get(id).category;
        if (!coverage.has(subject)) {
          chosen.push(id);
          coverage.add(subject);
        }
      }
      const chosenSet = new Set(chosen);
      chosen.push(...remaining.filter(id => !chosenSet.has(id)).slice(0, size - chosen.length));
      break;
    }
    for (const pool of available) {
      if (chosen.length === size) break;
      chosen.push(pool.shift());
    }
  }
  return shuffle(chosen);
}
