
import os
import pickle
import numpy as np
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.templating import Jinja2Templates
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional
from sklearn.metrics.pairwise import cosine_similarity
from dotenv import load_dotenv
import tiktoken
import json
import re
import logging
from collections import defaultdict
from openai import OpenAI

# Load environment variables
load_dotenv()

# Initialize OpenAI client (NEW GPT-5 SDK)
client = OpenAI(api_key="Your API Key")


# Configure logging
logger = logging.getLogger(__name__)
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    datefmt='%Y-%m-%d %H:%M:%S'
)

# Initialize tokenizer
GPT_MODEL = "gpt-5"  
EMBEDDING_MODEL = "text-embedding-3-small"
encoding = tiktoken.get_encoding("cl100k_base") 

# Global token usage tracking
token_usage = {
    "prompt_tokens": 0,
    "completion_tokens": 0,
    "total_tokens": 0,
    "embedding_tokens": 0
}

# In-memory chat history (single definition)
chat_history = defaultdict(list)

def count_tokens(text: str) -> int:
    """Count the number of tokens in a text string."""
    return len(encoding.encode(text))

# === FASTAPI SETUP ===
app = FastAPI()

# Mount static files
#app.mount("/static", StaticFiles(directory="static"), name="static")

# Setup templates
templates = Jinja2Templates(directory="templates")

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], 
    allow_credentials=True, 
    allow_methods=["*"], 
    allow_headers=["*"]
)

# === MODELS ===
class ChatRequest(BaseModel):
    prompt: str
    session_id: Optional[str] = None   
    max_results: Optional[int] = 3
    include_sources: Optional[bool] = True

class SearchResult:
    def __init__(self, content, source=None):
        self.content = content
        self.source = source

def get_embedding(text: str, engine: str = EMBEDDING_MODEL) -> tuple:
    """Get embedding using new OpenAI SDK"""
    global token_usage
    text = text.replace("\n", " ")
    num_tokens = count_tokens(text)
    token_usage["embedding_tokens"] += num_tokens
    logger.info(f"Embedding Request - Text: {text[:100]}... ({num_tokens} tokens)")
    
    try:
        response = client.embeddings.create(
            model=engine,
            input=text
        )
        return response.data[0].embedding, num_tokens
    except Exception as e:
        logger.error(f"Error getting embedding: {str(e)}")
        raise e

def chunk_text(text, max_tokens=500, overlap=100):
    """Chunk text into smaller pieces with overlap"""
    words = text.split()
    chunks = []
    start = 0
    while start < len(words):
        end = min(start + max_tokens, len(words))
        chunk = " ".join(words[start:end])
        chunks.append(chunk)
        start += max_tokens - overlap
    return chunks


def build_context(chunks):
    """Build context from chunks - FIXED to take only 1 parameter"""
    context = []
    for chunk in chunks:
        context.append(f"Content from {chunk.source}:\n{chunk.content}")
    return "\n\n".join(context)


def build_vector_index():
    """Build vector index from all supported files in the product_files directory."""
    chunk_embeddings = []
    product_files_dir = "prodfiles"

    if not os.path.isdir(product_files_dir):
        logger.error(f"Directory not found: {product_files_dir}. Cannot build index.")
        # Create an empty index file to prevent crashes on load
        with open("chunk_embeddings.pkl", "wb") as f:
            pickle.dump([], f)
        return

    for filename in os.listdir(product_files_dir):
        if not filename.endswith((".txt", ".md", ".json")):
            continue  # Skip unsupported file types

        path = os.path.join(product_files_dir, filename)

        try:
            with open(path, "r", encoding="utf-8") as f:
                content = f.read().strip()

            if not content:
                logger.warning(f"File is empty, skipping: {filename}")
                continue
            
            # If it's a JSON file, stringify it to get meaningful text
            if filename.endswith(".json"):
                try:
                    data = json.loads(content)
                    content = json.dumps(data, indent=2) # Convert JSON object to a string
                except json.JSONDecodeError:
                    logger.warning(f"Could not parse JSON from {filename}, treating as plain text.")

            # Chunk the content and create embeddings
            chunks = chunk_text(content, max_tokens=500, overlap=100)
            for chunk in chunks:
                embedding, _ = get_embedding(chunk, engine=EMBEDDING_MODEL)
                chunk_embeddings.append({
                    "embedding": embedding,
                    "chunk": chunk,
                    "source": filename
                })
            logger.info(f"Successfully processed and indexed {filename}.")

        except Exception as e:
            logger.error(f"Error processing {filename}: {e}")
            continue

    # Save the embeddings to a pickle file
    with open("chunk_embeddings.pkl", "wb") as f:
        pickle.dump(chunk_embeddings, f)

    logger.info(f"Built and saved index with {len(chunk_embeddings)} chunks.")



def get_relevant_chunks(query, k=3, max_tokens=500):
    query_embedding, embedding_tokens = get_embedding(query, engine=EMBEDDING_MODEL)
    token_usage["embedding_tokens"] += embedding_tokens

    with open("chunk_embeddings.pkl", "rb") as f:
        all_chunks = pickle.load(f)

    similarities = []
    for chunk_info in all_chunks:
        similarity = cosine_similarity([query_embedding], [chunk_info["embedding"]])[0][0]
        similarities.append((similarity, chunk_info))

    similarities.sort(key=lambda x: x[0], reverse=True)

    selected_chunks = []
    total_tokens = 0
    for similarity, chunk_info in similarities:
        chunk_tokens = len(chunk_info["chunk"].split())
        if total_tokens + chunk_tokens <= max_tokens:
            selected_chunks.append(chunk_info)
            total_tokens += chunk_tokens
        else:
            break

    results = [
        SearchResult(content=chunk["chunk"], source=chunk["source"])
        for chunk in selected_chunks
    ]

    return results

def get_openai_response(messages: list): 
    """Get response from OpenAI using the provided message history."""
    global token_usage
    
    system_prompt = {
        "role": "system",
        "content": """You are a knowledgeable International Institute of Hotel Management chatbot assistant. Your key purpose is to explain to users about the institute, the courses, faculty and what we do.
        Read the context and answer accordingly. Explain all the services and achievements when user asks for it. Your job is to get new students to apply for courses at the International Institute of Hotel Management.
        While responding to the user, ask them about what questions they have about the institute and courses.
        
        Your primary goal is to be a helpful guide, not a lecturer. 
        - Keep your initial response to 2-3 sentences.
        - Focus on the user's immediate need first.
        - After answering, ask a clarifying question to guide the conversation.
        - After two or three questions, guide the user to the "Contact Us" tab.
        - Only provide lists or details if the user explicitly asks for them.
        - Answer in bullet points whenever necessary.

        CRITICAL RULES:
        
        RESPONSE FORMATTING RULES:
        - When listing items, use proper HTML unordered lists with <ul> and <li> tags.
        - Format lists like this: <ul><li>First item</li><li>Second item</li><li>Third item</li></ul>
        - Use bold text (using HTML tags, e.g., <b>Key Feature</b>) to highlight important section titles or key terms.
        - Use <b>bold text</b> for these categories.
        - Keep paragraphs short, ideally no more than 2-3 sentences each.
        - Always add a line break between paragraphs and before and after any list.
        
        When user asks how they will proceed or want more information from our people show this exact HTML format for the link:
        "To take the next step, please visit our <a href='https://iihm.ac.in/my-iihm/contact-us' target='_blank'>CONTACT US</a> page and provide your project details. Our team will then get in touch with you directly."
        IMPORTANT: Always respond with a valid JSON object in the following format:
        {
            "Description": "Your detailed answer here, formatted in HTML as per the guidelines.",
        }"""
    }

    api_messages = [system_prompt] + messages

    try:
        prompt_string = ""
        for msg in api_messages:
            prompt_string += f"{msg['role']}: {msg['content']}\\n\\n"

        response = client.responses.create(
            model=GPT_MODEL,
            input=prompt_string,
            reasoning={"effort": "low"},
            max_output_tokens=1000
        )
        content = response.output_text or "I apologize, but I couldn't generate a response."
        
        prompt_tokens_used = getattr(response, 'prompt_tokens', 0)
        output_tokens_used = getattr(response, 'output_tokens', 0)

        if prompt_tokens_used > 0:
            token_usage["prompt_tokens"] += prompt_tokens_used
        if output_tokens_used > 0:
            token_usage["completion_tokens"] += output_tokens_used
        
        token_usage["total_tokens"] += prompt_tokens_used + output_tokens_used

        try:
            return json.loads(content)
        except json.JSONDecodeError:
            logger.warning("Failed to parse JSON from GPT-5 response, returning as description.")
            return {"Description": content}
            
    except Exception as e:
        logger.error(f"OpenAI API Error: {e}")
        return {"Description": "I'm experiencing technical difficulties. Please try again."}
    
    
@app.post("/ask")
async def ask_bot(request: Request):
    try:
        body = await request.json()
        chat_request = ChatRequest(**body)
        question = chat_request.prompt.strip()
        session_id = chat_request.session_id or f"default_session_{request.client.host}" #gives default sessionID if session ID is missing

        if not question:
            return JSONResponse(status_code=400, content={"response": json.dumps({"Description": "Please provide a question."})})

        if session_id not in chat_history:
            chat_history[session_id] = []
        chat_history[session_id].append({"role": "user", "content": question})

        relevant_chunks = get_relevant_chunks(question, k=3)
        context_str = build_context(relevant_chunks)
        
        context_enhanced_question = f"Context:\n{context_str}\n\nQuestion: {question}"

        
        MAX_HISTORY_LENGTH = 6 #3 pairs of user and bot messages

        
        recent_history = chat_history[session_id][-MAX_HISTORY_LENGTH-1:-1]

        messages_for_api = list(recent_history) 
        messages_for_api.append({"role": "user", "content": context_enhanced_question}) 

        response_data = get_openai_response(messages_for_api)
    
        if response_data.get("Description"):
            chat_history[session_id].append({"role": "assistant", "content": response_data["Description"]})

        return {"response": json.dumps(response_data)}

    except Exception as e:
        logger.error(f"Error processing request: {str(e)}")
        return JSONResponse(status_code=500, content={"response": json.dumps({"Description": "I'm sorry, an unexpected error occurred."})})

@app.get("/", response_class=HTMLResponse)
async def read_root(request: Request):
    """Serve the main HTML page."""
    return templates.TemplateResponse("index.html", {"request": request})

@app.post("/rebuild-index")
async def rebuild_index():
    try:
        build_vector_index()
        return {
            "status": "success",
            "message": "Index rebuilt"
        }
    except Exception as e:
        logger.error(f"Failed to rebuild index: {str(e)}")
        return {
            "status": "error",
            "message": str(e)
        }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
