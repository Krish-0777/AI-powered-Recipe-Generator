// server.js

import express from 'express';
import bodyParser from 'body-parser';
import cors from 'cors';
import mongoose from 'mongoose';
import { GoogleGenerativeAI } from '@google/generative-ai';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 2074;
const MONGO_URI = process.env.MONGO_URI;

// Initialize Gemini AI
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

// Middleware
app.use(cors({
    origin: true, // Allow all origins in development
    credentials: true
}));
app.use(bodyParser.json());

// --- MongoDB Connection ---
let mongoConnected = false;
if (MONGO_URI && !MONGO_URI.includes('<cluster>')) {
    mongoose.connect(MONGO_URI)
        .then(() => {
            console.log('MongoDB successfully connected');
            mongoConnected = true;
        })
        .catch(err => {
            console.error('MongoDB connection error:', err.message);
            console.log('Server will run without database functionality');
        });
} else {
    console.log('No valid MongoDB URI found. Server will run without database functionality');
}

// --- Mongoose Schema (for Saved Recipes) ---
const RecipeSchema = new mongoose.Schema({
    userId: { type: String, default: 'anonymous_user' },
    name: { type: String, required: true },
    ingredientsUsed: [String],
    recipeData: Object, 
    savedAt: { type: Date, default: Date.now }
});
const SavedRecipe = mongoose.model('SavedRecipe', RecipeSchema);

// --- Gemini AI Recipe Generation Function ---
const generateRecipeWithGemini = async (ingredients, preferences) => {
    const prompt = `
        You are an expert recipe generator. Based on the ingredients: [${ingredients.join(', ')}] 
        and the preferences: [${preferences.join(', ')}], create a single, unique recipe.

        Your response MUST be a valid JSON object ONLY, formatted EXACTLY as follows:
        {
          "name": "Recipe Name",
          "image": "A high-quality, relevant placeholder image URL for the dish",
          "instructions": ["Step 1.", "Step 2.", "Step 3.", ...],
          "measurements": ["1 cup Ingredient A", "2 tbsp Ingredient B", ...],
          "missing_ingredients": ["Item C", "Item D", ...],
          "preferences": "${preferences.join(', ')}"
        }
        
        Ensure the 'missing_ingredients' list contains only 3-5 items crucial for the dish that are NOT in the initial ingredients list.
    `;

    try {
        const result = await model.generateContent(prompt);
        const response = await result.response;
        const text = response.text();
        
        // Extract JSON from response (may contain markdown code blocks)
        let jsonText = text.trim();
        if (jsonText.startsWith('```json')) {
            jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
        } else if (jsonText.startsWith('```')) {
            jsonText = jsonText.replace(/```\n?/g, '');
        }
        
        return JSON.parse(jsonText);

    } catch (error) {
        console.error("Gemini AI Error:", error.message);
        throw new Error("Failed to generate recipe. Check API key and network.");
    }
};

// --- API Routes ---

// 1. Generate Recipe (Gemini AI)
app.post('/api/generate', async (req, res) => {
    const { ingredients, preferences } = req.body;
    
    if (!ingredients || ingredients.length === 0) {
        return res.status(400).json({ error: 'Ingredients list cannot be empty.' });
    }

    try {
        const recipeResult = await generateRecipeWithGemini(ingredients, preferences || []);
        
        // Use a reliable food image service or placeholder
        const dishType = preferences.find(p => ['Indian', 'Chinese', 'Italian', 'Mexican', 'Thai', 'Continental'].includes(p)) || 'food';
        recipeResult.image = `./recipe-generator-frontend/recipe-image.webp`; // Local recipe image
        
        res.json(recipeResult);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// 2. Save Recipe (Database)
app.post('/api/save', async (req, res) => {
    if (!mongoConnected) {
        return res.status(503).json({ error: 'Database not connected. Cannot save recipes.' });
    }
    
    const { name, ingredientsUsed, recipeData } = req.body;
    
    try {
        const newSavedRecipe = new SavedRecipe({ name, ingredientsUsed, recipeData });
        await newSavedRecipe.save();
        res.status(201).json({ message: 'Recipe saved successfully!', id: newSavedRecipe._id });
    } catch (error) {
        console.error('Save recipe error:', error);
        res.status(500).json({ error: 'Failed to save recipe.', details: error.message });
    }
});

// 3. Get all saved recipes
app.get('/api/recipes', async (req, res) => {
    if (!mongoConnected) {
        return res.status(503).json({ error: 'Database not connected.' });
    }
    
    try {
        const recipes = await SavedRecipe.find().sort({ savedAt: -1 });
        res.json(recipes);
    } catch (error) {
        console.error('Get recipes error:', error);
        res.status(500).json({ error: 'Failed to fetch recipes.' });
    }
});


// --- Server Start ---
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});