import os
from dotenv import load_dotenv
from supabase import create_client, Client

load_dotenv()

url = os.getenv("SUPABASE_URL")
key = os.getenv("SUPABASE_KEY")

EXPECTED_TABLES = {
    "profiles": ["id", "machine_id", "username", "avatar_url", "created_at", "updated_at"],
    "music_history": ["id", "user_id", "song_id", "song_metadata", "source", "played_at"],
    "favorites": ["id", "user_id", "song_id", "song_metadata", "source", "created_at"],
    "song_tags": ["id", "user_id", "song_id", "tag_name", "created_at"],
    "user_tags": ["id", "user_id", "tag_name", "created_at"],
    "daily_recommendations": [
        "id",
        "user_id",
        "date",
        "batch_index",
        "song_list",
        "generated_at",
        "source_summary",
        "created_at",
    ],
    "search_history": ["id", "user_id", "query", "searched_at"],
    "url_cache": ["id", "song_id", "play_url", "source", "expires_at", "created_at"],
}

def check_tables():
    if not url or not key:
        print("Missing Supabase credentials")
        return

    supabase: Client = create_client(url, key)

    for table, columns in EXPECTED_TABLES.items():
        try:
            supabase.table(table).select("*").limit(1).execute()
            print(f"[OK] table '{table}' exists and is accessible.")
        except Exception as e:
            print(f"[ERR] table '{table}': {e}")
            continue

        for column in columns:
            try:
                supabase.table(table).select(column).limit(1).execute()
                print(f"  [OK] column '{column}'")
            except Exception as e:
                print(f"  [ERR] column '{column}': {e}")

if __name__ == "__main__":
    check_tables()
