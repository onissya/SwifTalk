import { 
    WebSocketServer,
    WebSocketGateway,
    OnGatewayConnection,
    OnGatewayDisconnect,   
    SubscribeMessage
} from "@nestjs/websockets";


import { Server, Socket } from "socket.io";
import * as jwt from "jsonwebtoken";
import { MessagesService } from "../messages/messages.service";
import { ChatService } from "./chat.service";
import { RealtimeService } from "../realtime/realtime.service";

type JwtPayload = {
    id: number;
};

@WebSocketGateway ({
    cors: {
        origin: ["http://localhost:3000"],
    },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect{
    
    @WebSocketServer()
    server!: Server;

    private users = new Map<number, Set<string>>();

    constructor(
        private readonly messageService: MessagesService,
        private readonly chatService: ChatService,
        private readonly realtimeService: RealtimeService,
    ) {}

    afterInit() {
        this.realtimeService.setServer(this.server);
    }

    handleConnection(client: Socket) {
        try{
            const jwtSecret = process.env.JWT_TOKEN;

            if (!jwtSecret) {
                client.disconnect();
                return;
            }

            const token  = client.handshake.auth.token;

            if (!token) {
                client.disconnect();
                return;
            }

            const decoded = jwt.verify(token, jwtSecret) as JwtPayload;
            
            client.data.userId = decoded.id;

            if (!this.users.has(decoded.id)) {
                this.users.set(decoded.id, new Set());
            }

            const userSockets = this.users.get(decoded.id)!;
            const isFirstConnection = userSockets.size === 0;
            userSockets.add(client.id);

            console.log(`User connected: ${decoded.id}`);

            if (isFirstConnection) {
                this.realtimeService.emitUserOnline(decoded.id);
            }
        }catch{
            client.disconnect();
        }
    }

    handleDisconnect(client: Socket) {
        const userId = client.data.userId as number | undefined;

        if (userId == null) {
            return;
        }

        const userSockets = this.users.get(userId);

        if (!userSockets) {
            return;
        }

        userSockets.delete(client.id);

        if (userSockets.size === 0) {
            this.users.delete(userId);
            console.log(`User offline: ${userId}`);
            this.realtimeService.emitUserOffline(userId);
        }
    }

    getUserSockets(userId: number): string[] {
        return Array.from(this.users.get(userId) ?? []);
    }

    @SubscribeMessage('join_chat')
    handleJoinChat(client: Socket, payload: { chatId: number }) {
    const chatRoom = `chat_${payload.chatId}`;
    client.join(chatRoom);
    console.log(`Client ${client.id} joined chat room ${chatRoom}`);
    }

    @SubscribeMessage('send_message')
    async handleMessage(client: Socket, payload: { chatId: number, content: string }) {
        const userId = client.data.userId as number | undefined;

        if (userId == null) {
            return;
        }

        const message = await this.messageService.createMessage(
            userId,
            payload.chatId,
            payload.content,
        );

        return message;
    }

    @SubscribeMessage('read_messages')
    async  handleReadMessages(client: Socket, payload: { chatId: number, lastMessageId: number }) {
        const userId = client.data.userId as number | undefined;

        if (userId == null) {
            return;
        }

        await this.chatService.markChatRead(userId, payload.chatId);
    }
}

