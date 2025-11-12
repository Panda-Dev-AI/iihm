import requests
from bs4 import BeautifulSoup
from urllib.parse import urljoin, urlparse
import json
import time
from collections import deque

class WebsiteScraper:
    def __init__(self, base_url, max_pages=100, delay=1):
        """
        Initialize the website scraper
        
        Args:
            base_url: The starting URL to scrape
            max_pages: Maximum number of pages to scrape (default: 100)
            delay: Delay between requests in seconds (default: 1)
        """
        self.base_url = base_url
        self.domain = urlparse(base_url).netloc
        self.max_pages = max_pages
        self.delay = delay
        self.visited_urls = set()
        self.scraped_data = []
        
    def is_valid_url(self, url):
        """Check if URL belongs to the same domain"""
        parsed = urlparse(url)
        return parsed.netloc == self.domain
    
    def get_page_content(self, url):
        """Fetch and parse a webpage"""
        try:
            headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
            response = requests.get(url, headers=headers, timeout=10)
            response.raise_for_status()
            return BeautifulSoup(response.content, 'html.parser')
        except Exception as e:
            print(f"Error fetching {url}: {str(e)}")
            return None
    
    def extract_text_content(self, soup):
        """Extract meaningful text content from the page"""
        # Remove script and style elements
        for script in soup(["script", "style", "nav", "footer"]):
            script.decompose()
        
        # Get text
        text = soup.get_text()
        
        # Clean up text
        lines = (line.strip() for line in text.splitlines())
        chunks = (phrase.strip() for line in lines for phrase in line.split("  "))
        text = ' '.join(chunk for chunk in chunks if chunk)
        
        return text
    
    def extract_links(self, soup, current_url):
        """Extract all valid links from the page"""
        links = set()
        for anchor in soup.find_all('a', href=True):
            link = urljoin(current_url, anchor['href'])
            # Remove fragments
            link = link.split('#')[0]
            if self.is_valid_url(link) and link not in self.visited_urls:
                links.add(link)
        return links
    
    def scrape(self):
        """Main scraping method using BFS approach"""
        queue = deque([self.base_url])
        self.visited_urls.add(self.base_url)
        
        print(f"Starting to scrape: {self.base_url}")
        print(f"Domain: {self.domain}")
        print(f"Max pages: {self.max_pages}\n")
        
        pages_scraped = 0
        
        while queue and pages_scraped < self.max_pages:
            current_url = queue.popleft()
            print(f"[{pages_scraped + 1}/{self.max_pages}] Scraping: {current_url}")
            
            # Get page content
            soup = self.get_page_content(current_url)
            if soup is None:
                continue
            
            # Extract page data
            title = soup.title.string if soup.title else "No Title"
            text_content = self.extract_text_content(soup)
            
            # Store scraped data
            page_data = {
                'url': current_url,
                'title': title,
                'content': text_content,
                'word_count': len(text_content.split())
            }
            self.scraped_data.append(page_data)
            pages_scraped += 1
            
            # Extract and queue new links
            new_links = self.extract_links(soup, current_url)
            for link in new_links:
                if link not in self.visited_urls:
                    queue.append(link)
                    self.visited_urls.add(link)
            
            print(f"  → Title: {title[:60]}...")
            print(f"  → Word count: {page_data['word_count']}")
            print(f"  → Found {len(new_links)} new links\n")
            
            # Respectful delay
            time.sleep(self.delay)
        
        print(f"\n✅ Scraping complete! Scraped {pages_scraped} pages.")
        return self.scraped_data
    
    def save_to_json(self, filename='scraped_data.json'):
        """Save scraped data to JSON file"""
        with open(filename, 'w', encoding='utf-8') as f:
            json.dump(self.scraped_data, f, indent=2, ensure_ascii=False)
        print(f"💾 Data saved to {filename}")
    
    def save_to_text(self, filename='scraped_data.txt'):
        """Save scraped data to text file"""
        with open(filename, 'w', encoding='utf-8') as f:
            for page in self.scraped_data:
                f.write(f"{'='*80}\n")
                f.write(f"URL: {page['url']}\n")
                f.write(f"Title: {page['title']}\n")
                f.write(f"{'='*80}\n\n")
                f.write(page['content'])
                f.write(f"\n\n{'='*80}\n\n")
        print(f"💾 Data saved to {filename}")
    
    def get_statistics(self):
        """Print scraping statistics"""
        if not self.scraped_data:
            print("No data scraped yet!")
            return
        
        total_words = sum(page['word_count'] for page in self.scraped_data)
        avg_words = total_words / len(self.scraped_data)
        
        print("\n" + "="*50)
        print("SCRAPING STATISTICS")
        print("="*50)
        print(f"Total pages scraped: {len(self.scraped_data)}")
        print(f"Total words collected: {total_words:,}")
        print(f"Average words per page: {avg_words:.0f}")
        print(f"Total unique URLs visited: {len(self.visited_urls)}")
        print("="*50)


def main():
    # Get URL from user
    url = input("Enter the website URL to scrape: ").strip()
    
    if not url.startswith('http'):
        url = 'https://' + url
    
    # Get optional parameters
    try:
        max_pages = input("Max pages to scrape (default 100): ").strip()
        max_pages = int(max_pages) if max_pages else 100
    except:
        max_pages = 100
    
    try:
        delay = input("Delay between requests in seconds (default 1): ").strip()
        delay = float(delay) if delay else 1.0
    except:
        delay = 1.0
    
    # Create scraper and run
    scraper = WebsiteScraper(url, max_pages=max_pages, delay=delay)
    scraper.scrape()
    scraper.get_statistics()
    
    # Save data
    scraper.save_to_json('scraped_data.json')
    scraper.save_to_text('scraped_data.txt')
    
    print("\n✨ All done! Check scraped_data.json and scraped_data.txt for results.")


if __name__ == "__main__":
    main()
