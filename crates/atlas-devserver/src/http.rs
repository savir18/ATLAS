//! A tiny HTTP/1.1 server for local development and tests: one thread per connection, keep-alive,
//! Content-Length bodies only. Requests are handled one at a time by the caller.
//! (tiny_http now and then left one of several simultaneous connections unanswered.)

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{channel, Receiver, Sender};

pub struct Request {
    pub method: String,
    pub url: String,
    pub body: Vec<u8>,
    reply: Sender<Reply>,
}

struct Reply {
    status: u16,
    content_type: String,
    body: Vec<u8>,
}

impl Request {
    pub fn respond(self, status: u16, content_type: &str, body: Vec<u8>) {
        let _ = self.reply.send(Reply { status, content_type: content_type.into(), body });
    }
}

pub fn serve(port: u16) -> std::io::Result<Receiver<Request>> {
    let listener = TcpListener::bind(("127.0.0.1", port))?;
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let tx = tx.clone();
            std::thread::spawn(move || {
                let _ = connection(stream, tx);
            });
        }
    });
    Ok(rx)
}

fn connection(stream: TcpStream, tx: Sender<Request>) -> std::io::Result<()> {
    stream.set_nodelay(true)?;
    let mut out = stream.try_clone()?;
    let mut input = BufReader::new(stream);
    loop {
        let mut line = String::new();
        if input.read_line(&mut line)? == 0 {
            return Ok(());
        }
        let mut parts = line.split_whitespace();
        let (method, url) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("/").to_string());
        let (mut length, mut close) = (0usize, false);
        loop {
            let mut h = String::new();
            if input.read_line(&mut h)? == 0 || h.trim().is_empty() {
                break;
            }
            let Some((k, v)) = h.split_once(':') else { continue };
            if k.eq_ignore_ascii_case("content-length") {
                length = v.trim().parse().unwrap_or(0);
            } else if k.eq_ignore_ascii_case("connection") {
                close = v.trim().eq_ignore_ascii_case("close");
            }
        }
        let mut body = vec![0; length];
        input.read_exact(&mut body)?;
        let head = method == "HEAD";
        let (reply, answer) = channel();
        if tx.send(Request { method, url, body, reply }).is_err() {
            return Ok(());
        }
        let r = answer.recv().unwrap_or(Reply { status: 500, content_type: "text/plain".into(), body: vec![] });
        let mut msg = format!("HTTP/1.1 {} X\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: {}\r\n", r.status, r.content_type).into_bytes();
        if r.status != 204 {
            msg.extend(format!("Content-Length: {}\r\n", r.body.len()).bytes());
        }
        msg.extend(b"\r\n");
        if !head && r.status != 204 {
            msg.extend(r.body);
        }
        out.write_all(&msg)?;
        if close {
            return Ok(());
        }
    }
}
