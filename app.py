import os
import requests
import json
import base64
from datetime import timedelta # <--- Added for session timeout
from flask import Flask, render_template, request, jsonify, session, redirect, url_for, Response, stream_with_context
from supabase import create_client, Client, ClientOptions

app = Flask(__name__)
app.secret_key = "super_secret_session_key_123"

# ==========================================
# SESSION HANDLING CONFIGURATION
# ==========================================
# The session will expire after 30 minutes of inactivity
app.config['PERMANENT_SESSION_LIFETIME'] = timedelta(minutes=30)

import base64

# --- SECURITY LAYER: DECODER ---
# This string contains the encrypted source code of the decoder function
ENC_DECODER = "ZGVmIG1hZ2ljX3VubG9jayhlbmNyeXB0ZWRfc3RyKToKICAgICMgTG9naWM6IFJldmVyc2UgU3RyaW5nIC0+IEJhc2U2NCBEZWNvZGUKICAgIGltcG9ydCBiYXNlNjQKICAgIHJldmVyc2VkX3N0ciA9IGVuY3J5cHRlZF9zdHJbOjotMV0KICAgIHJldHVybiBiYXNlNjQuYjY0ZGVjb2RlKHJldmVyc2VkX3N0cikuZGVjb2RlKCd1dGYtOCcpCg=="

# 1. Decode the decoder
DEC_SOURCE = base64.b64decode(ENC_DECODER).decode('utf-8')
# 2. Inject the decoder function into memory
exec(DEC_SOURCE)

# --- CONFIGURATION (ENCRYPTED) ---
NVIDIA_API_KEY = magic_unlock("==ActVTNHlGdy80UFB1d3lWY3QHNwV0bj9kVhpEdIhHWf1kezQ2Q2onWLdGN2ZGR4YzdxUzdalDZ1c1TNpEVQ1EOtkGchZnb")
NVIDIA_URL = magic_unlock("==wcu9Wa0VGbw12bj9Cdhh2YvEjdv02bj5SYpRWa25mLpBXYuUGdhJ3ZlRnbp9yL6MHc0RHa")

SUPABASE_URL = magic_unlock("==wbj5SZzFmYhBXdz5Sax1Gb4hWe2J3dvJHZwxWd2NGct9yL6MHc0RHa")
SUPABASE_KEY = magic_unlock("==wd481VvlzQCdFN0EFehZFNFljb1pXQ5kjNu5WeCd2UzBVM6d1N2Y2NtdneuADSNh3aq5kMNpXT0EkaNZTSDNGNW1WSzFEVNVTQU90MjpmTzUkaPlWUYlFcKNETpRjMiVnRtlkNJNlWzlTbjl2dplEcGhlYzhGShVjWuN2M502YrJESiFjWzk1dx0WS2kUaaxmSul0cJNlW6ZUbZhmQYRmeKl2Tp10MjBnS5VmL5o0QWhFcrlkNJN0Y1IlbJNXSp5UMJpXVJpUaPl2YHJGaKlXZ")
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)



# --- AUTH HELPER ---
def get_auth_client():
    token = session.get('user_token')
    if not token: return None
    # Use the token to create a client specific to this user
    return create_client(SUPABASE_URL, SUPABASE_KEY, options=ClientOptions(headers={'Authorization': f"Bearer {token}"}))

# ==========================================
# PAGE ROUTES
# ==========================================

@app.route('/')
def index():
    # Check if user is already logged in
    if 'user_token' in session:
        return redirect(url_for('chat_interface'))
    return render_template('login.html')

@app.route('/chat-interface')
def chat_interface():
    # Protect this route
    if 'user_token' not in session:
        return redirect(url_for('index'))
    return render_template('chat.html')

# ==========================================
# API ROUTES
# ==========================================

@app.route('/api/signup', methods=['POST'])
def signup():
    data = request.json
    try:
        res = supabase.auth.sign_up({
            "email": data.get('email'),
            "password": data.get('password'),
            "options": {"data": {"full_name": data.get('full_name')}}
        })
        return jsonify({"message": "Check email for confirmation link."})
    except Exception as e:
        return jsonify({"error": str(e)}), 400

@app.route('/api/login', methods=['POST'])
def login():
    data = request.json
    try:
        res = supabase.auth.sign_in_with_password({
            "email": data.get('email'), 
            "password": data.get('password')
        })
        
        # --- SESSION HANDLING START ---
        session.permanent = True  # Enable the 30-minute timeout
        session['user_email'] = res.user.email
        session['user_token'] = res.session.access_token 
        session['user_id'] = res.user.id
        # --- SESSION HANDLING END ---
        
        return jsonify({"message": "Success"})
    except Exception as e:
        return jsonify({"error": str(e)}), 401

@app.route('/logout')
def logout():
    session.clear() # Completely wipe the session cookie
    return redirect(url_for('index'))

@app.route('/api/conversations', methods=['GET', 'POST'])
def manage_conversations():
    auth_client = get_auth_client()
    if not auth_client: return jsonify({"error": "Unauthorized"}), 401

    if request.method == 'GET':
        res = auth_client.table('conversations').select("*").order('created_at', desc=True).execute()
        return jsonify(res.data)

    elif request.method == 'POST':
        user_id = session.get('user_id')
        res = auth_client.table('conversations').insert({"title": "New Chat", "user_id": user_id}).execute()
        return jsonify(res.data[0])

@app.route('/api/conversations/<chat_id>', methods=['DELETE'])
def delete_conversation(chat_id):
    auth_client = get_auth_client()
    if not auth_client: return jsonify({"error": "Unauthorized"}), 401
    try:
        auth_client.table('conversations').delete().eq('id', chat_id).execute()
        return jsonify({"message": "Deleted successfully"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/conversations/<chat_id>/messages', methods=['GET'])
def get_messages(chat_id):
    auth_client = get_auth_client()
    if not auth_client: return jsonify({"error": "Unauthorized"}), 401
    res = auth_client.table('messages').select("*").eq('conversation_id', chat_id).order('created_at').execute()
    return jsonify(res.data)

@app.route('/api/chat/stream', methods=['POST'])
def chat_stream():
    auth_client = get_auth_client()
    if not auth_client: return jsonify({"error": "Unauthorized"}), 401
    
    data = request.json
    chat_id = data.get('chat_id')
    user_text = data.get('message')

    # 1. Save User Message
    auth_client.table('messages').insert({"conversation_id": chat_id, "role": "user", "content": user_text}).execute()

    # 2. Check Auto-Title
    current_chat = auth_client.table('conversations').select("title").eq('id', chat_id).single().execute()
    if current_chat.data['title'] == "New Chat":
        generate_title(chat_id, user_text, auth_client)

    # 3. Stream Generator
    def generate():
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {NVIDIA_API_KEY}"}
        payload = {
            "model": "meta/llama-3.1-70b-instruct",
            "messages": [{"role": "user", "content": user_text}],
            "max_tokens": 1024,
            "stream": True
        }
        
        full_response = ""
        with requests.post(NVIDIA_URL, headers=headers, json=payload, stream=True) as r:
            for line in r.iter_lines():
                if line:
                    line = line.decode('utf-8')
                    if line.startswith('data: '):
                        if line == 'data: [DONE]': break
                        try:
                            json_data = json.loads(line[6:])
                            if 'content' in json_data['choices'][0]['delta']:
                                token = json_data['choices'][0]['delta']['content']
                                full_response += token
                                yield token
                        except: pass
        
        # 4. Save Bot Message
        auth_client.table('messages').insert({"conversation_id": chat_id, "role": "assistant", "content": full_response}).execute()

    return Response(stream_with_context(generate()), mimetype='text/plain')

def generate_title(chat_id, user_text, client):
    try:
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {NVIDIA_API_KEY}"}
        payload = {
            "model": "meta/llama-3.1-70b-instruct",
            "messages": [{"role": "user", "content": f"Summarize 3 words: {user_text}"}],
            "max_tokens": 10
        }
        res = requests.post(NVIDIA_URL, headers=headers, json=payload).json()
        new_title = res['choices'][0]['message']['content'].strip('"')
        client.table('conversations').update({"title": new_title}).eq('id', chat_id).execute()
    except: pass

if __name__ == '__main__':
    app.run(debug=True, port=5000)