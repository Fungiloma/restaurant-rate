-- Qué guardado del móvil dejó cada versión, para reconocerlo si se repite. Sin él, en lo que suben las versiones anteriores de la app, se reconoce por la cuenta y el contenido.
ALTER TABLE visit_history ADD COLUMN save TEXT;
