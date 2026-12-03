-- seed.sql — Dados 100% sintéticos para ambiente de desenvolvimento/teste
-- Nunca utilizar dados reais de comerciantes, clientes ou faturas neste ficheiro.

INSERT INTO public.users (id, email, display_name, password_hash)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'owner.alfa@edvania.test',
    'Comerciante Alfa (Teste)',
    'scrypt:00000000000000000000000000000000:0000000000000000000000000000000000000000000000000000000000000000'
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'owner.beta@edvania.test',
    'Comerciante Beta (Teste)',
    'scrypt:00000000000000000000000000000000:0000000000000000000000000000000000000000000000000000000000000000'
  )
ON CONFLICT DO NOTHING;

INSERT INTO public.stores (id, name, currency, timezone, status)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Mercearia Alfa (Sintética)', 'AOA', 'Africa/Luanda', 'active'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Cosmética Beta (Sintética)', 'AOA', 'Africa/Luanda', 'active')
ON CONFLICT DO NOTHING;

INSERT INTO public.store_memberships (store_id, user_id, role, status)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'owner', 'active'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'owner', 'active')
ON CONFLICT DO NOTHING;
