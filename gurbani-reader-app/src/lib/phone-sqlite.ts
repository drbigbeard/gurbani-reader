// One doorway to the phone's SQLite plugin, shared by the reading database and the personal
// store. The plugin's consistency check compares the connections this object knows about with
// the ones the phone holds, and closes or forgets any it was not told of. With two separate
// objects, opening the reading database closed the personal store, and every save then failed.
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';

export const phoneSqlite = new SQLiteConnection(CapacitorSQLite);
