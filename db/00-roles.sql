-- Se ejecuta una única vez, al crear el volumen de PostgreSQL.
--
-- Dos roles distintos a propósito:
--   eg_owner      → dueño del esquema, ejecuta migraciones y semillas.
--   enguardia_app → rol de la API. No es dueño de nada y no tiene BYPASSRLS,
--                   así Row Level Security también se le aplica a él. Es lo
--                   que convierte el aislamiento por tenant en una garantía
--                   de la base de datos y no en una promesa del código.

-- La contraseña viene de la variable de entorno POSTGRES_APP_PASSWORD del
-- PROPIO contenedor de Postgres (no de la API). \getenv existe en psql desde
-- PostgreSQL 15 (el compose usa la imagen 16) y es la forma más simple de
-- parametrizar un script que Postgres ejecuta por su cuenta al crear el
-- volumen, sin envolverlo en un .sh.
--
-- FALLO QUE ESTO CORRIGE: antes la contraseña estaba escrita aquí como texto
-- fijo ('enguardia_app'), sin relación alguna con lo que se pusiera en
-- APP_PASSWORD del .env. La API intentaba autenticar con la contraseña del
-- .env y Postgres exigía la de este archivo: coincidían por accidente en
-- desarrollo porque nadie la había cambiado, y fallarían siempre en
-- cualquier instalación real con una contraseña generada de verdad.
\getenv app_password POSTGRES_APP_PASSWORD
CREATE ROLE enguardia_app LOGIN PASSWORD :'app_password';

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
