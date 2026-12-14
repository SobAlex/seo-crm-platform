// Keep this entry point so old commands fail explicitly, before loading any configuration.
console.error(
  'Демосид этапов 1–7 отключён. Системные данные создаются миграциями. ' +
  'Для тестовых данных используйте сценарии на изолированной PostgreSQL.',
);
process.exitCode = 1;
