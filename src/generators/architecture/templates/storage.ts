import { file, lines } from '../dart';

export function preferencesStorage(): string {
  return file(
    lines(
      "import 'package:shared_preferences/shared_preferences.dart';",
      '',
      '/// Key-value storage for non-sensitive settings.',
      'class PreferencesStorage {',
      '  PreferencesStorage({SharedPreferencesAsync? preferences})',
      '    : _preferences = preferences ?? SharedPreferencesAsync();',
      '',
      '  final SharedPreferencesAsync _preferences;',
      '',
      '  Future<String?> readString(String key) => _preferences.getString(key);',
      '',
      '  Future<void> writeString(String key, String value) =>',
      '      _preferences.setString(key, value);',
      '',
      '  Future<bool?> readBool(String key) => _preferences.getBool(key);',
      '',
      '  Future<void> writeBool(String key, {required bool value}) =>',
      '      _preferences.setBool(key, value);',
      '',
      '  Future<void> remove(String key) => _preferences.remove(key);',
      '}',
    ),
  );
}

export function secureStorage(): string {
  return file(
    lines(
      "import 'package:flutter_secure_storage/flutter_secure_storage.dart';",
      '',
      '/// Encrypted storage for tokens and other secrets.',
      'class SecureStorage {',
      '  const SecureStorage({FlutterSecureStorage? storage})',
      '    : _storage = storage ?? const FlutterSecureStorage();',
      '',
      '  final FlutterSecureStorage _storage;',
      '',
      '  Future<String?> read(String key) => _storage.read(key: key);',
      '',
      '  Future<void> write(String key, String value) =>',
      '      _storage.write(key: key, value: value);',
      '',
      '  Future<void> delete(String key) => _storage.delete(key: key);',
      '',
      '  Future<void> clear() => _storage.deleteAll();',
      '}',
    ),
  );
}

export function customStorage(): string {
  return file(
    lines(
      '/// Contract for the app\'s key-value storage. Implement it with the storage',
      '/// solution of your choice and register it in dependency injection.',
      'abstract interface class KeyValueStorage {',
      '  Future<String?> read(String key);',
      '',
      '  Future<void> write(String key, String value);',
      '',
      '  Future<void> delete(String key);',
      '}',
    ),
  );
}
