// Import examples shown on the Import page (tests/domain/io.test.ts checks that they import cleanly).

export const IMPORT_JSON_EXAMPLE = `[
  {
    "slot": "IV",
    "set": "Black Wing",
    "rarity": "Legendary",
    "level": 5,
    "main": { "stat": "Crit Chance", "value": 27 },
    "subs": [["Crit DMG", 6.4], ["ATK", 13], ["ATK%", 3], ["Extra DMG", 3.1]],
    "equippedBy": "Renoa",
    "locked": true
  }
]`;

export const IMPORT_CSV_EXAMPLE = `slot,set,rarity,level,main_stat,main_value,sub1_stat,sub1_value,sub2_stat,sub2_value,sub3_stat,sub3_value,sub4_stat,sub4_value,locked,equipped_by,tags
Desire,Spark of Passion,Legendary,5,Passion DMG,16,Crit Chance,3.4,Crit DMG,10.5,ATK%,2.1,HP,11,no,,keep`;
