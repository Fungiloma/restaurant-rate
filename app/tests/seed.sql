INSERT INTO groups (id, name, is_public, created_at) VALUES ('fundadores', 'Constitución', 1, 1);
INSERT INTO people (id, group_id, name, created_at) VALUES ('p-ana', 'fundadores', 'Ana', 1), ('p-bea', 'fundadores', 'Bea', 1), ('p-carlos', 'fundadores', 'Carlos', 1);
-- Tokens de prueba: 'token-ana' (administra) y 'token-bea'.
INSERT INTO invites (token_hash, group_id, role, person_id, expires_at) VALUES ('HASH_ANA', 'fundadores', 'owner', 'p-ana', 9999999999999), ('HASH_BEA', 'fundadores', 'member', 'p-bea', 9999999999999);
INSERT INTO visits (id, group_id, restaurant, category, city, country, visited_at, score, data, created_at, updated_at) VALUES
 ('v1', 'fundadores', 'Bar "El Ñu"', 'Bar', 'Valencia', 'España', 1700000000000, 8, '{"diners":["p-ana","p-bea"],"mainShared":false,"starters":[],"mains":[{"id":"m1","name":"Arroz","dinerId":"p-ana","scores":{"p-ana":9},"skipped":[]},{"id":"m2","name":"Fideuà","dinerId":"p-bea","scores":{"p-bea":7},"skipped":[]}],"desserts":[{"id":"d1","name":"Flan","scores":{"p-ana":5,"p-bea":5},"skipped":["p-ana","p-bea"]}],"adjustments":{},"pricePerPerson":20,"note":"<b>Volveremos</b>"}', 1, 1);
